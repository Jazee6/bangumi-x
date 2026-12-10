import { env } from "cloudflare:test";
import { afterEach, describe, vi, expect, test } from "vitest";

import { SSR_REQUEST_HEADER } from "share";

import { createMemoryDirectoryRepository } from "./directory";
import { createApp } from "./index";
import {
  MAINTENANCE_INTERVAL_MS,
  REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS,
  runRequestMaintenance,
} from "./maintenance";

const originalCaches = globalThis.caches;

afterEach(() => {
  globalThis.caches = originalCaches;
});

/** Runs maintenance once per 15-minute slot, starting at the slot after `start`. */
function slotRunner(
  directory: ReturnType<typeof createMemoryDirectoryRepository>,
  start: Date,
  request: (path: string) => Promise<Response>,
) {
  let now = start;
  return {
    get now() {
      return now;
    },
    async run() {
      now = new Date(now.getTime() + MAINTENANCE_INTERVAL_MS);
      return runRequestMaintenance({ directory, now, request });
    },
  };
}

function installMemoryCache() {
  const entries = new Map<string, Response>();
  const key = (request: RequestInfo | URL) =>
    request instanceof Request ? request.url : String(request);
  globalThis.caches = {
    open: async () => ({
      match: async (request: RequestInfo | URL) => entries.get(key(request))?.clone(),
      put: async (request: RequestInfo | URL, response: Response) => {
        entries.set(key(request), response.clone());
      },
      delete: async (request: RequestInfo | URL) => entries.delete(key(request)),
    }),
  } as unknown as CacheStorage;
}

describe("request-driven directory maintenance", () => {
  test("spends one request per 15-minute lease and rotates the lanes", async () => {
    const directory = createMemoryDirectoryRepository();
    const now = new Date("2026-09-13T12:00:00.000Z");
    await directory.recordDiscoveries(
      [
        {
          resourceType: "subject",
          externalId: "42",
          discoverySource: "direct_access",
          indexStatus: "index",
          indexReason: "subject_verified",
        },
      ],
      new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000),
    );

    const requested: string[] = [];
    const request = vi.fn(async (path: string) => {
      requested.push(path);
      return Response.json({ ok: true });
    });

    const first = await runRequestMaintenance({ directory, now, request });
    expect(first).toMatchObject({ acquired: true, requests: 1, historicalQuarters: 1 });
    expect(requested).toEqual([expect.stringMatching(/^\/rankings\?/)]);

    const sameSlot = await runRequestMaintenance({ directory, now, request });
    expect(sameSlot).toEqual({
      acquired: false,
      requests: 0,
      refreshedEntities: 0,
      historicalQuarters: 0,
      seededSubjects: 0,
    });

    // The last slot of the hour puts the stale entity refresh first.
    const refresh = await runRequestMaintenance({
      directory,
      now: new Date(now.getTime() + 3 * MAINTENANCE_INTERVAL_MS),
      request,
    });
    expect(refresh).toMatchObject({ requests: 1, refreshedEntities: 1 });
    expect(requested.at(-1)).toBe("/subjects/42");
  });

  test("allows only one concurrent request to acquire the hourly lease", async () => {
    const directory = createMemoryDirectoryRepository();
    const now = new Date("2026-09-13T12:00:00.000Z");
    const request = vi.fn(async () => Response.json({ ok: true }));

    const results = await Promise.all([
      runRequestMaintenance({ directory, now, request }),
      runRequestMaintenance({ directory, now, request }),
    ]);

    expect(results.filter((result) => result.acquired)).toHaveLength(1);
    expect(request).toHaveBeenCalledTimes(1);
  });

  test("caps actual upstream calls from maintenance subrequests", async () => {
    const fetch = vi.fn(async () => Response.json({ total: 0, data: [] }));
    const app = createApp({
      fetch,
      now: () => new Date("2026-09-13T12:00:00.000Z"),
      random: () => 1,
    });

    const bindings = {
      BGM_API_URL: "https://api.example.test",
      WEB_ORIGIN: "https://web.example.test",
    };
    // Each quarter fetches three months, so the second one runs out of budget.
    const first = await app.request(
      "/rankings?year=2025&season=winter&page=1&pageSize=24",
      { headers: { "X-Bangumi-Maintenance": "1" } },
      bindings,
    );
    const second = await app.request(
      "/rankings?year=2024&season=autumn&page=1&pageSize=24",
      { headers: { "X-Bangumi-Maintenance": "1" } },
      bindings,
    );

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(fetch).toHaveBeenCalledTimes(REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS);
  });

  test("never samples maintenance inside an in-process SSR call", async () => {
    const sampledRequest = async (headers: Record<string, string>) => {
      const app = createApp({
        fetch: vi.fn(async () => new Response(null, { status: 404 })),
        now: () => new Date("2026-09-13T12:00:00.000Z"),
        random: () => 0,
      });
      const deferred: Promise<unknown>[] = [];
      const executionCtx = {
        waitUntil: (promise: Promise<unknown>) => deferred.push(promise),
        passThroughOnException: () => undefined,
        props: {},
      };
      await app.request(
        "/subjects/1",
        { headers: { "CF-Ray": "external", ...headers } },
        {
          BGM_API_URL: "https://api.example.test",
          WEB_ORIGIN: "https://web.example.test",
          DB: env.DB,
        },
        executionCtx,
      );
      await Promise.allSettled(deferred);
      return deferred.length;
    };

    expect(await sampledRequest({})).toBe(1);
    expect(await sampledRequest({ [SSR_REQUEST_HEADER]: "1" })).toBe(0);
  });

  test("ignores the maintenance header on requests arriving through Cloudflare", async () => {
    const fetch = vi.fn(async () => Response.json({ total: 0, data: [] }));
    const app = createApp({
      fetch,
      now: () => new Date("2026-09-13T12:00:00.000Z"),
      random: () => 1,
    });

    const response = await app.request(
      "/rankings?year=2024&season=spring&page=1&pageSize=24",
      { headers: { "X-Bangumi-Maintenance": "1", "CF-Ray": "external" } },
      { BGM_API_URL: "https://api.example.test", WEB_ORIGIN: "https://web.example.test" },
    );

    expect(response.status).toBe(200);
    expect(fetch).toHaveBeenCalledTimes(3);
  });

  test("keeps the rankings backfill cursor until the quarter succeeds", async () => {
    const directory = createMemoryDirectoryRepository();
    const now = new Date("2026-09-13T12:00:00.000Z");
    await directory.setSyncState("rankings:backfill-cursor", "2024/spring", now);
    const lease = new Date(now.getTime() - 2 * 60 * 60 * 1000);

    const failing = vi.fn(async () => new Response(null, { status: 429 }));
    await directory.setSyncState("request-maintenance:lease", "done", lease);
    await runRequestMaintenance({ directory, now, request: failing });
    expect((await directory.getSyncState("rankings:backfill-cursor"))?.value).toBe("2024/spring");

    const succeeding = vi.fn(async () => Response.json({ ok: true }));
    await directory.setSyncState("request-maintenance:lease", "done", lease);
    const result = await runRequestMaintenance({ directory, now, request: succeeding });
    expect(result.historicalQuarters).toBe(1);
    expect((await directory.getSyncState("rankings:backfill-cursor"))?.value).toBe("2024/winter");
  });

  test("purges expired records once per lease without blocking directory work", async () => {
    const directory = createMemoryDirectoryRepository();
    const now = new Date("2026-09-13T12:00:00.000Z");
    const purgeExpiredRecords = vi.fn(async () => {
      throw new Error("D1 unavailable");
    });
    const request = vi.fn(async () => Response.json({ ok: true }));
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const first = await runRequestMaintenance({ directory, now, request, purgeExpiredRecords });
    const second = await runRequestMaintenance({ directory, now, request, purgeExpiredRecords });

    expect(first.acquired).toBe(true);
    expect(first.historicalQuarters).toBe(1);
    expect(second.acquired).toBe(false);
    expect(purgeExpiredRecords).toHaveBeenCalledTimes(1);
  });

  test("completes cold quarters within the hourly upstream budget", async () => {
    installMemoryCache();
    const directory = createMemoryDirectoryRepository();
    const start = new Date("2026-09-13T12:00:00.000Z");
    await directory.setSyncState("rankings:backfill-cursor", "2024/spring", start);
    await directory.recordDiscoveries(
      ["9", "10", "11"].map((externalId) => ({
        resourceType: "subject" as const,
        externalId,
        discoverySource: "daily_broadcast" as const,
        indexStatus: "pending" as const,
        indexReason: "schedule_unverified",
      })),
      start,
    );
    let now = start;
    const upstreamHours: number[] = [];
    const fetch = vi.fn(async (input: string | URL | Request) => {
      upstreamHours.push(Math.floor(now.getTime() / 3_600_000));
      return /\/v0\/subjects\/\d+$/.test(new URL(String(input)).pathname)
        ? new Response(null, { status: 404 })
        : Response.json({ total: 0, data: [] });
    });
    const app = createApp({ fetch, now: () => now, random: () => 1, directory: () => directory });
    const bindings = {
      BGM_API_URL: "https://api.example.test",
      WEB_ORIGIN: "https://web.example.test",
    };
    const request = async (path: string) =>
      app.request(path, { headers: { "X-Bangumi-Maintenance": "1" } }, bindings);

    const cursors: string[] = [];
    for (let run = 0; run < 12; run += 1) {
      now = new Date(now.getTime() + MAINTENANCE_INTERVAL_MS);
      await runRequestMaintenance({ directory, now, request });
      cursors.push((await directory.getSyncState("rankings:backfill-cursor"))?.value ?? "");
    }

    expect(cursors).toContain("2024/winter");
    expect(cursors).toContain("2023/autumn");
    const perHour = new Map<number, number>();
    for (const hour of upstreamHours) perHour.set(hour, (perHour.get(hour) ?? 0) + 1);
    for (const calls of perHour.values()) {
      expect(calls).toBeLessThanOrEqual(REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS);
    }
  });

  test("marks a stale entity unavailable after a confirmed 404", async () => {
    const directory = createMemoryDirectoryRepository();
    // The last slot of the hour puts the stale entity refresh first.
    const now = new Date("2027-01-02T00:45:00.000Z");
    await directory.recordDiscoveries(
      [
        {
          resourceType: "subject",
          externalId: "9",
          discoverySource: "direct_access",
          indexStatus: "index",
          indexReason: "subject_verified",
        },
      ],
      new Date("2026-01-01T00:00:00.000Z"),
    );

    const request = vi.fn(async (path: string) =>
      path === "/subjects/9" ? new Response(null, { status: 404 }) : Response.json({ ok: true }),
    );
    const result = await runRequestMaintenance({ directory, now, request });

    expect(result.refreshedEntities).toBe(1);
    const unavailable = await directory.listEntries({
      resourceType: "subject",
      indexStatus: "noindex",
      limit: 10,
      offset: 0,
    });
    expect(unavailable.map((entry) => entry.externalId)).toContain("9");
  });

  test("seeds daily broadcast subjects first and picks up later ones", async () => {
    const directory = createMemoryDirectoryRepository();
    const start = new Date("2026-10-14T23:45:00.000Z");
    const seed = (externalId: string, discoverySource: "daily_broadcast" | "rankings", at: Date) =>
      directory.recordDiscoveries(
        [
          {
            resourceType: "subject",
            externalId,
            discoverySource,
            indexStatus: "index",
            indexReason: "subject_verified",
          },
        ],
        at,
      );
    await seed("1", "rankings", new Date(start.getTime() - 3000));
    await seed("2", "daily_broadcast", new Date(start.getTime() - 2000));
    await seed("3", "daily_broadcast", new Date(start.getTime() - 1000));

    const seeded: string[] = [];
    const request = vi.fn(async (path: string) => {
      const match = /^\/subjects\/(\d+)\/characters$/.exec(path);
      if (match) seeded.push(match[1]!);
      return Response.json({ ok: true });
    });
    const runner = slotRunner(directory, start, request);

    const first = await runner.run();
    expect(first.requests).toBe(1);
    // Daily broadcast goes ahead of the historical backfill.
    expect(request).toHaveBeenLastCalledWith("/subjects/2/characters");
    await seed("4", "daily_broadcast", runner.now);
    for (let run = 0; run < 15; run += 1) {
      expect((await runner.run()).requests).toBeLessThanOrEqual(1);
    }

    expect(seeded).toEqual(["2", "3", "4", "1"]);
  });

  test("keeps the seed cursor when a subject fails to load", async () => {
    const directory = createMemoryDirectoryRepository();
    const start = new Date("2026-10-14T23:45:00.000Z");
    await directory.recordDiscoveries(
      [
        {
          resourceType: "subject",
          externalId: "2",
          discoverySource: "daily_broadcast",
          indexStatus: "index",
          indexReason: "subject_verified",
        },
      ],
      start,
    );
    const request = vi.fn(async (path: string) =>
      path.endsWith("/persons") ? new Response(null, { status: 502 }) : Response.json({ ok: true }),
    );
    const runner = slotRunner(directory, start, request);

    let seededSubjects = 0;
    for (let run = 0; run < 6; run += 1) seededSubjects += (await runner.run()).seededSubjects;

    expect(seededSubjects).toBe(0);
    // The failed step is retried without fetching the characters again.
    expect(request.mock.calls.filter(([path]) => path === "/subjects/2/characters")).toHaveLength(
      1,
    );
    expect(
      request.mock.calls.filter(([path]) => path === "/subjects/2/persons").length,
    ).toBeGreaterThan(1);
    expect(await directory.getSyncState("relations:seed-cursor:daily_broadcast")).toBeNull();
  });

  test("verifies pending seed subjects instead of skipping them", async () => {
    const directory = createMemoryDirectoryRepository();
    let now = new Date("2026-10-15T00:00:00.000Z");
    const batch = new Date(now.getTime() - 1000);
    await directory.recordDiscoveries(
      ["1", "2", "3"].map((externalId) => ({
        resourceType: "subject" as const,
        externalId,
        discoverySource: "daily_broadcast" as const,
        indexStatus: "pending" as const,
        indexReason: "schedule_unverified",
      })),
      batch,
    );
    // A visit verified "2" before maintenance reached the batch.
    await directory.recordDiscoveries(
      [
        {
          resourceType: "subject",
          externalId: "2",
          discoverySource: "daily_broadcast",
          indexStatus: "index",
          indexReason: "subject_verified",
        },
      ],
      batch,
    );

    const seeded: string[] = [];
    const request = vi.fn(async (path: string) => {
      const match = /^\/subjects\/(\d+)\/characters$/.exec(path);
      if (match) seeded.push(match[1]!);
      if (path === "/subjects/3") return Response.json({ title: "R18", nsfw: true });
      if (/^\/subjects\/\d+$/.test(path)) return Response.json({ title: "条目", nsfw: false });
      return Response.json({ ok: true });
    });
    for (let run = 0; run < 16; run += 1) {
      now = new Date(now.getTime() + MAINTENANCE_INTERVAL_MS);
      await runRequestMaintenance({ directory, now, request });
    }

    expect(seeded).toEqual(["1", "2"]);
    expect(request).toHaveBeenCalledWith("/subjects/1");
    expect(request).not.toHaveBeenCalledWith("/subjects/2");
    expect(request).not.toHaveBeenCalledWith("/subjects/3/characters");
  });

  test("moves on to other seed sources once daily broadcast is drained", async () => {
    const directory = createMemoryDirectoryRepository();
    const start = new Date("2026-10-14T23:45:00.000Z");
    await directory.recordDiscoveries(
      [
        { externalId: "1", discoverySource: "daily_broadcast" as const },
        { externalId: "2", discoverySource: "annual_popular" as const },
      ].map((item) => ({
        ...item,
        resourceType: "subject" as const,
        indexStatus: "index" as const,
        indexReason: "subject_verified",
      })),
      start,
    );
    const request = vi.fn(async (_path: string) => Response.json({ ok: true }));
    const runner = slotRunner(directory, start, request);

    let seededSubjects = 0;
    for (let run = 0; run < 12; run += 1) seededSubjects += (await runner.run()).seededSubjects;

    expect(seededSubjects).toBe(2);
    expect(
      request.mock.calls.map(([path]) => path).filter((path) => path.startsWith("/subjects/")),
    ).toEqual([
      "/subjects/1/characters",
      "/subjects/1/persons",
      "/subjects/2/characters",
      "/subjects/2/persons",
    ]);
  });
});
