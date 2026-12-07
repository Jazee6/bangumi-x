import type { ExecutionContext } from "@cloudflare/workers-types";
import type { Bindings } from "server";
import { SSR_REQUEST_HEADER } from "share";

import { runWithServerFetcher, type ServerFetcher } from "@/lib/server-fetch-context";

const DEFAULT_PROD_SERVER_URL = "https://s.bgmx.jaze.top";

export interface EdgeCacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface ServerAppLike {
  fetch(request: Request, env?: Bindings, ctx?: ExecutionContext): Response | Promise<Response>;
}

export interface WebHandlerLike {
  fetch(request: Request): Response | Promise<Response>;
}

export interface MergedWorkerOptions {
  serverApp: ServerAppLike;
  webHandler: WebHandlerLike;
  getCache?: () => EdgeCacheLike | undefined;
  isDev?: boolean;
}

export function getDefaultEdgeCache(): EdgeCacheLike | undefined {
  const caches = (globalThis as { caches?: { default?: EdgeCacheLike } }).caches;
  return caches?.default;
}

function parseServerUrl(serverUrlValue?: string): URL {
  try {
    return new URL(serverUrlValue || DEFAULT_PROD_SERVER_URL);
  } catch {
    return new URL(DEFAULT_PROD_SERVER_URL);
  }
}

export function isServerHost(requestUrl: URL, serverUrlValue?: string): boolean {
  const serverUrl = parseServerUrl(serverUrlValue);
  const isLocal = serverUrl.hostname === "localhost" || serverUrl.hostname === "127.0.0.1";
  if (isLocal) {
    return requestUrl.host.toLowerCase() === serverUrl.host.toLowerCase();
  }
  return requestUrl.hostname.toLowerCase() === serverUrl.hostname.toLowerCase();
}

export function isCacheableWebRequest(request: Request): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  const url = new URL(request.url);
  return !url.pathname.startsWith("/_serverFn");
}

const TRACKING_QUERY_PARAMS = new Set([
  "fbclid",
  "gclid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "spm",
  "from",
  "isappinstalled",
  "vd_source",
]);

function isTrackingParam(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith("utm_") || TRACKING_QUERY_PARAMS.has(lower);
}

export function buildWebCacheKey(request: Request): Request {
  const url = new URL(request.url);
  for (const key of Array.from(url.searchParams.keys())) {
    if (isTrackingParam(key)) {
      url.searchParams.delete(key);
    }
  }
  url.searchParams.sort();
  return new Request(url.toString(), { method: "GET" });
}

export function isCacheableWebResponse(response: Response): boolean {
  if (response.status !== 200 && response.status !== 301 && response.status !== 308) return false;
  if (response.headers.has("Set-Cookie")) return false;
  if (response.headers.get("Vary")?.trim() === "*") return false;

  const cacheControl = response.headers.get("Cache-Control");
  if (!cacheControl) return false;

  const directives = cacheControl
    .split(",")
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  if (!directives.includes("public")) return false;
  if (
    directives.includes("private") ||
    directives.includes("no-store") ||
    directives.includes("no-cache")
  ) {
    return false;
  }

  return directives.some((directive) => {
    const match = /^(?:s-)?max-age=(\d+)$/.exec(directive);
    return match !== null && Number(match[1]) > 0;
  });
}

function toHeadResponse(response: Response): Response {
  return new Response(null, {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  });
}

function createInProcessServerFetcher(
  serverApp: ServerAppLike,
  incomingRequest: Request,
  env: Bindings,
  ctx?: ExecutionContext,
): ServerFetcher {
  const canonicalServerUrl = parseServerUrl(env.SERVER_URL);
  const cfRay = incomingRequest.headers.get("CF-Ray");

  return async (request: Request): Promise<Response> => {
    const sourceUrl = new URL(request.url);
    const targetUrl = new URL(`${sourceUrl.pathname}${sourceUrl.search}`, canonicalServerUrl);
    const headers = new Headers(request.headers);
    headers.set(SSR_REQUEST_HEADER, "1");
    if (cfRay && !headers.has("CF-Ray")) {
      headers.set("CF-Ray", cfRay);
    }

    const serverRequest = new Request(targetUrl, {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : request.body,
    });
    return await serverApp.fetch(serverRequest, env, ctx);
  };
}

export function createMergedWorkerHandler({
  serverApp,
  webHandler,
  getCache = getDefaultEdgeCache,
  isDev = false,
}: MergedWorkerOptions) {
  return {
    async fetch(request: Request, env?: Bindings, ctx?: ExecutionContext): Promise<Response> {
      const url = new URL(request.url);
      if (isServerHost(url, env?.SERVER_URL)) {
        return await serverApp.fetch(request, env, ctx);
      }

      const cache = !isDev && isCacheableWebRequest(request) ? getCache() : undefined;
      const cacheKey = cache ? buildWebCacheKey(request) : undefined;

      if (cache && cacheKey) {
        try {
          const cached = await cache.match(cacheKey);
          if (cached) {
            return request.method === "HEAD" ? toHeadResponse(cached) : cached;
          }
        } catch {
          // Cache read failures fall through to live SSR rendering.
        }
      }

      const executeWeb = () => Promise.resolve(webHandler.fetch(request));
      const response =
        !isDev && env
          ? await runWithServerFetcher(
              createInProcessServerFetcher(serverApp, request, env, ctx),
              executeWeb,
            )
          : await executeWeb();

      if (cache && cacheKey && request.method === "GET" && isCacheableWebResponse(response)) {
        const storeTask = cache.put(cacheKey, response.clone()).catch(() => undefined);
        if (ctx) {
          ctx.waitUntil(storeTask);
        } else {
          await storeTask;
        }
      }

      return response;
    },
  };
}
