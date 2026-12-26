import type { ExecutionContext } from "@cloudflare/workers-types";
import type { Bindings } from "server";
import { SSR_REQUEST_HEADER } from "share";

import { runWithServerFetcher, type ServerFetcher } from "@/lib/server-fetch-context";

const DEFAULT_PROD_SERVER_URL = "https://bgmx.jaze.top/api";
/** Better Auth's own base path inside the Server app, served on the Web host as is. */
const AUTH_BASE_PATH = "/api/auth/";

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
  /** Identifies this build, so cached HTML never outlives the hashed assets it links to. */
  buildId?: string;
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

function serverPathPrefix(serverUrl: URL) {
  return serverUrl.pathname.replace(/\/+$/, "");
}

/** A host that serves only the Server API: a SERVER_URL without a path, as in local dev. */
export function isServerHost(requestUrl: URL, serverUrlValue?: string): boolean {
  const serverUrl = parseServerUrl(serverUrlValue);
  if (serverPathPrefix(serverUrl)) return false;
  const isLocal = serverUrl.hostname === "localhost" || serverUrl.hostname === "127.0.0.1";
  if (isLocal) {
    return requestUrl.host.toLowerCase() === serverUrl.host.toLowerCase();
  }
  return requestUrl.hostname.toLowerCase() === serverUrl.hostname.toLowerCase();
}

/**
 * Maps a public API URL under SERVER_URL's path on the Web host (`https://bgmx.jaze.top/api/...`) to
 * the Server app's own path, keeping the origin; null when the URL is not such an API request.
 * Better Auth already lives at `/api/auth/*` inside Server, so those paths pass unchanged (ADR 0022).
 */
export function toServerApiUrl(requestUrl: URL, serverUrlValue?: string): URL | null {
  const serverUrl = parseServerUrl(serverUrlValue);
  const prefix = serverPathPrefix(serverUrl);
  if (!prefix || requestUrl.origin !== serverUrl.origin) return null;
  const { pathname } = requestUrl;
  if (pathname !== prefix && !pathname.startsWith(`${prefix}/`)) return null;
  const target = new URL(requestUrl);
  if (!pathname.startsWith(AUTH_BASE_PATH)) {
    target.pathname = pathname.slice(prefix.length) || "/";
  }
  return target;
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

const BUILD_ID_PARAM = "__build";

export function buildWebCacheKey(request: Request, buildId?: string): Request {
  const url = new URL(request.url);
  for (const key of Array.from(url.searchParams.keys())) {
    if (isTrackingParam(key)) {
      url.searchParams.delete(key);
    }
  }
  if (buildId) url.searchParams.set(BUILD_ID_PARAM, buildId);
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

/** Longest `Retry-After` the Server sent while this page rendered, set only by 429/503 replies. */
interface RetryAfterTracker {
  seconds?: number;
}

function trackRetryAfter(tracker: RetryAfterTracker, response: Response) {
  if (response.status !== 429 && response.status !== 503) return;
  const seconds = Number(response.headers.get("Retry-After"));
  if (Number.isInteger(seconds) && seconds > 0) {
    tracker.seconds = Math.max(tracker.seconds ?? 0, seconds);
  }
}

/**
 * A page that failed because the Bangumi upstream was down or our upstream budget was spent is a
 * temporary outage, not a bug: report 503 with Retry-After so crawlers come back instead of
 * treating it as a broken page (ADR 0020).
 */
function asTemporaryOutage(response: Response, tracker: RetryAfterTracker): Response {
  if (response.status !== 500 || tracker.seconds === undefined) return response;
  const headers = new Headers(response.headers);
  headers.set("Retry-After", String(tracker.seconds));
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: 503, statusText: "Service Unavailable", headers });
}

function createInProcessServerFetcher(
  serverApp: ServerAppLike,
  incomingRequest: Request,
  env: Bindings,
  ctx: ExecutionContext | undefined,
  tracker: RetryAfterTracker,
): ServerFetcher {
  const canonicalServerOrigin = parseServerUrl(env.SERVER_URL).origin;
  const cfRay = incomingRequest.headers.get("CF-Ray");

  return async (request: Request): Promise<Response> => {
    const sourceUrl = new URL(request.url);
    const targetUrl =
      toServerApiUrl(sourceUrl, env.SERVER_URL) ??
      new URL(`${sourceUrl.pathname}${sourceUrl.search}`, canonicalServerOrigin);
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
    const response = await serverApp.fetch(serverRequest, env, ctx);
    trackRetryAfter(tracker, response);
    return response;
  };
}

export function createMergedWorkerHandler({
  serverApp,
  webHandler,
  getCache = getDefaultEdgeCache,
  buildId,
  isDev = false,
}: MergedWorkerOptions) {
  return {
    async fetch(request: Request, env?: Bindings, ctx?: ExecutionContext): Promise<Response> {
      const url = new URL(request.url);
      if (isServerHost(url, env?.SERVER_URL)) {
        return await serverApp.fetch(request, env, ctx);
      }
      const apiUrl = toServerApiUrl(url, env?.SERVER_URL);
      if (apiUrl) {
        return await serverApp.fetch(new Request(apiUrl, request), env, ctx);
      }

      const cache = !isDev && isCacheableWebRequest(request) ? getCache() : undefined;
      const cacheKey = cache ? buildWebCacheKey(request, buildId) : undefined;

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
      const tracker: RetryAfterTracker = {};
      const response = asTemporaryOutage(
        !isDev && env
          ? await runWithServerFetcher(
              createInProcessServerFetcher(serverApp, request, env, ctx, tracker),
              executeWeb,
            )
          : await executeWeb(),
        tracker,
      );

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
