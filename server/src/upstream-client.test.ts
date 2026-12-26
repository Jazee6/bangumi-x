import { describe, expect, test, vi } from "vitest";

import { REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS } from "./maintenance";
import { createUpstreamClient, UpstreamUnavailableError } from "./upstream-client";

const now = new Date("2026-09-13T12:00:00.000Z");

function request(id: number) {
  return new Request(`https://api.example.test/v0/characters/${id}`);
}

describe("shared upstream client", () => {
  test("caps background work at half of the per-minute budget", async () => {
    const fetch = vi.fn(async () => Response.json({}));
    const client = createUpstreamClient(fetch, () => now);

    for (let id = 1; id <= 15; id += 1) {
      await client.load(request(id), { gated: true, priority: "background" });
    }
    await expect(
      client.load(request(16), { gated: true, priority: "background" }),
    ).rejects.toMatchObject({ status: 429, code: "UPSTREAM_RATE_LIMITED" });

    const foreground = await client.load(request(17), { gated: true, priority: "foreground" });
    expect(foreground.response.ok).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(16);
  });

  test("never makes a request wait for another request's upstream fetch", async () => {
    const pending: Array<() => void> = [];
    const fetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          pending.push(() => resolve(Response.json({})));
        }),
    );
    const client = createUpstreamClient(fetch, () => now);

    const loads = [1, 2, 3, 4, 5, 6].map((id) =>
      client.load(request(id), {
        gated: true,
        priority: id % 2 === 0 ? "background" : "foreground",
      }),
    );
    await vi.waitFor(() => expect(pending).toHaveLength(6));

    for (const resolve of pending) resolve();
    await Promise.all(loads);
  });

  test("bounds each upstream attempt with a timeout signal", async () => {
    const fetch = vi.fn(async (_input: string | URL | Request, _init?: RequestInit) =>
      Response.json({}),
    );
    const client = createUpstreamClient(fetch, () => now);

    await client.load(request(1), { gated: true, priority: "foreground" });

    expect(fetch.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });

  test("gives slow subject browsing a longer timeout than other requests", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const client = createUpstreamClient(
      async () => Response.json({}),
      () => now,
    );
    const options = { gated: true, priority: "foreground" } as const;

    await client.load(request(1), options);
    await client.load(
      new Request("https://api.example.test/v0/subjects?type=2&year=2023&month=1"),
      options,
    );

    expect(timeout.mock.calls).toEqual([[4000], [10_000]]);
    timeout.mockRestore();
  });

  test("does not retry an attempt that timed out", async () => {
    const fetch = vi.fn(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });
    const client = createUpstreamClient(fetch, () => now);

    await expect(
      client.load(request(1), { gated: true, priority: "foreground" }),
    ).rejects.toBeInstanceOf(UpstreamUnavailableError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("limits maintenance to its hourly upstream budget", async () => {
    const fetch = vi.fn(async () => Response.json({}));
    const client = createUpstreamClient(fetch, () => now);

    for (let id = 1; id <= REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS; id += 1) {
      await client.load(request(id), { gated: true, priority: "maintenance" });
    }
    await expect(
      client.load(request(REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS + 1), {
        gated: true,
        priority: "maintenance",
      }),
    ).rejects.toMatchObject({ status: 429 });
    expect(fetch).toHaveBeenCalledTimes(REQUEST_MAINTENANCE_MAX_UPSTREAM_CALLS);
  });

  test("does not spend the budget on ungated requests", async () => {
    const fetch = vi.fn(async () => Response.json({}));
    const client = createUpstreamClient(fetch, () => now);

    for (let id = 1; id <= 5; id += 1) {
      await client.load(request(id), { gated: false, priority: "maintenance" });
    }
    expect(fetch).toHaveBeenCalledTimes(5);
  });
});
