import { describe, expect, mock, test } from "bun:test";
import type { ExecutionContext } from "@cloudflare/workers-types";
import type { Bindings } from "server";
import { SSR_REQUEST_HEADER } from "share";

import { fetchWithServerContext } from "./server-fetch-context";
import {
  buildWebCacheKey,
  createMergedWorkerHandler,
  isCacheableWebResponse,
  isServerHost,
  type EdgeCacheLike,
} from "./worker-entry";

function createMemoryCache(): EdgeCacheLike & { entries: Map<string, Response> } {
  const entries = new Map<string, Response>();
  return {
    entries,
    async match(request: Request) {
      const found = entries.get(`${request.method}:${request.url}`);
      return found ? found.clone() : undefined;
    },
    async put(request: Request, response: Response) {
      entries.set(`${request.method}:${request.url}`, response.clone());
    },
  };
}

const prodEnv: Bindings = {
  WEB_ORIGIN: "https://bgmx.jaze.top",
  SERVER_URL: "https://s.bgmx.jaze.top",
};

describe("merged Cloudflare Worker entry", () => {
  test("distinguishes Web and Server hosts in both production and local dev", () => {
    expect(isServerHost(new URL("https://s.bgmx.jaze.top/schedule"), prodEnv.SERVER_URL)).toBe(
      true,
    );
    expect(isServerHost(new URL("https://bgmx.jaze.top/schedule"), prodEnv.SERVER_URL)).toBe(false);
    expect(isServerHost(new URL("https://www.bgmx.jaze.top/about"), prodEnv.SERVER_URL)).toBe(
      false,
    );
    expect(isServerHost(new URL("http://localhost:8787/schedule"), "http://localhost:8787")).toBe(
      true,
    );
    expect(isServerHost(new URL("http://localhost:3000/schedule"), "http://localhost:8787")).toBe(
      false,
    );
  });

  test("normalizes query parameter order, strips tracking params, and drops cookies in Web cache keys", () => {
    const first = buildWebCacheKey(
      new Request("https://bgmx.jaze.top/discover/anime?b=2&utm_source=x&fbclid=1&a=1", {
        headers: { Cookie: "session=abc" },
      }),
    );
    const second = buildWebCacheKey(
      new Request("https://bgmx.jaze.top/discover/anime?a=1&b=2&spm=abc", {
        headers: { Cookie: "session=xyz" },
      }),
    );
    expect(first.url).toBe("https://bgmx.jaze.top/discover/anime?a=1&b=2");
    expect(first.url).toBe(second.url);
    expect(first.headers.get("Cookie")).toBeNull();
  });

  test("only marks 200/301/308 public responses with positive TTL and no Set-Cookie as cacheable", () => {
    expect(
      isCacheableWebResponse(
        new Response(null, {
          status: 301,
          headers: {
            Location: "/discover/anime",
            "Cache-Control": "public, max-age=86400",
          },
        }),
      ),
    ).toBe(true);
    expect(
      isCacheableWebResponse(
        new Response("ok", {
          status: 200,
          headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
        }),
      ),
    ).toBe(true);
    expect(
      isCacheableWebResponse(
        new Response("ok", {
          status: 200,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableWebResponse(
        new Response("ok", {
          status: 200,
          headers: {
            "Cache-Control": "public, max-age=3600",
            "Set-Cookie": "sid=1; HttpOnly",
          },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableWebResponse(
        new Response("not found", {
          status: 404,
          headers: { "Cache-Control": "public, max-age=3600" },
        }),
      ),
    ).toBe(false);
    expect(
      isCacheableWebResponse(
        new Response("ok", {
          status: 200,
          headers: { "Cache-Control": "public, max-age=0" },
        }),
      ),
    ).toBe(false);
  });

  test("routes Server host directly to Hono without touching Web or Web cache", async () => {
    const cache = createMemoryCache();
    const serverFetch = mock(async (request: Request) => Response.json({ url: request.url }));
    const webFetch = mock(async () => new Response("web"));
    const handler = createMergedWorkerHandler({
      serverApp: { fetch: serverFetch },
      webHandler: { fetch: webFetch },
      getCache: () => cache,
    });

    const response = await handler.fetch(
      new Request("https://s.bgmx.jaze.top/subjects/42"),
      prodEnv,
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ url: "https://s.bgmx.jaze.top/subjects/42" });
    expect(serverFetch).toHaveBeenCalledTimes(1);
    expect(webFetch).toHaveBeenCalledTimes(0);
    expect(cache.entries.size).toBe(0);
  });

  test("dispatches SSR Server calls in-process with CF-Ray and X-Bangumi-X-SSR forwarded", async () => {
    const cache = createMemoryCache();
    const receivedRequests: Request[] = [];
    const serverFetch = mock(async (request: Request) => {
      receivedRequests.push(request);
      return Response.json({ ok: true });
    });
    const webFetch = mock(async () => {
      const apiRes = await fetchWithServerContext(new Request("https://override.test/schedule"));
      const data = (await apiRes.json()) as { ok: boolean };
      return new Response(`rendered:${String(data.ok)}`, {
        status: 200,
        headers: { "Cache-Control": "public, max-age=3600" },
      });
    });

    const handler = createMergedWorkerHandler({
      serverApp: { fetch: serverFetch },
      webHandler: { fetch: webFetch },
      getCache: () => cache,
    });

    const waitUntilCalls: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (promise: Promise<unknown>) => {
        waitUntilCalls.push(promise);
      },
    } as unknown as ExecutionContext;

    const first = await handler.fetch(
      new Request("https://bgmx.jaze.top/", {
        headers: { "CF-Ray": "ray-abc123", Cookie: "session=secret" },
      }),
      prodEnv,
      ctx,
    );
    await Promise.all(waitUntilCalls);

    expect(await first.text()).toBe("rendered:true");
    expect(receivedRequests).toHaveLength(1);
    expect(receivedRequests[0]?.url).toBe("https://s.bgmx.jaze.top/schedule");
    expect(receivedRequests[0]?.headers.get(SSR_REQUEST_HEADER)).toBe("1");
    expect(receivedRequests[0]?.headers.get("CF-Ray")).toBe("ray-abc123");

    // Second GET with different Cookie hits edge cache without invoking Web SSR or Server again.
    const second = await handler.fetch(
      new Request("https://bgmx.jaze.top/", {
        headers: { Cookie: "session=other" },
      }),
      prodEnv,
      ctx,
    );
    expect(await second.text()).toBe("rendered:true");
    expect(webFetch).toHaveBeenCalledTimes(1);
    expect(serverFetch).toHaveBeenCalledTimes(1);

    // HEAD hits the same cached entry and returns an empty body.
    const head = await handler.fetch(
      new Request("https://bgmx.jaze.top/", { method: "HEAD" }),
      prodEnv,
      ctx,
    );
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");
    expect(webFetch).toHaveBeenCalledTimes(1);
  });

  test("bypasses edge cache for private, no-store, and server function routes", async () => {
    const cache = createMemoryCache();
    let renders = 0;
    const webFetch = mock(async (request: Request) => {
      renders += 1;
      const url = new URL(request.url);
      if (url.pathname === "/collections") {
        return new Response(`private-${renders}`, {
          status: 200,
          headers: { "Cache-Control": "private, no-store, max-age=0" },
        });
      }
      return new Response(`fn-${renders}`, {
        status: 200,
        headers: { "Cache-Control": "public, max-age=3600" },
      });
    });

    const handler = createMergedWorkerHandler({
      serverApp: { fetch: async () => new Response("server") },
      webHandler: { fetch: webFetch },
      getCache: () => cache,
    });

    const firstPrivate = await handler.fetch(
      new Request("https://bgmx.jaze.top/collections"),
      prodEnv,
    );
    const secondPrivate = await handler.fetch(
      new Request("https://bgmx.jaze.top/collections"),
      prodEnv,
    );
    expect(await firstPrivate.text()).toBe("private-1");
    expect(await secondPrivate.text()).toBe("private-2");

    const fnFirst = await handler.fetch(
      new Request("https://bgmx.jaze.top/_serverFn/probe"),
      prodEnv,
    );
    const fnSecond = await handler.fetch(
      new Request("https://bgmx.jaze.top/_serverFn/probe"),
      prodEnv,
    );
    expect(await fnFirst.text()).toBe("fn-3");
    expect(await fnSecond.text()).toBe("fn-4");
    expect(cache.entries.size).toBe(0);
  });
});
