// Cloudflare Snippet: serves the cover proxy (`/api/images`) before the Worker so that cache
// hits and most misses cost no Worker invocation (ADR 0023). Mirrors server/src/routes/images.ts
// and server/src/poster.ts; anything it does not handle is forwarded to the Worker unchanged.
// Snippets have no bindings or env, so the Web host is a constant here.

const WEB_HOST = "bgmx.jaze.top";
const POSTER_HOSTS = new Set(["lain.bgm.tv", "bgmimg.anibt.net"]);
const ALLOWED_IMAGE_PATHS = [/^(?:\/r\/\d+)?\/pic\/cover\//, /^(?:\/r\/\d+)?\/pic\/crt\//];
const IMAGE_VARIANTS = new Set(["grid", "common", "large"]);
const IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";
/** A path no route serves, so these entries never collide with the Worker's own caches.default use. */
const CACHE_KEY_BASE = `https://${WEB_HOST}/__snippets/images`;
export const SOURCE_HEADER = "X-Bangumi-X-Edge";

/** @param {string | null} referer */
export function isAllowedImageReferer(referer) {
  if (!referer) return true;
  try {
    const host = new URL(referer).hostname.toLowerCase();
    return (
      host === WEB_HOST ||
      host.endsWith(`.${WEB_HOST}`) ||
      host === "servicewechat.com" ||
      host.endsWith(".servicewechat.com")
    );
  } catch {
    return false;
  }
}

/** @param {string | null} value */
export function parseAllowedPosterUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (
      (url.protocol === "https:" || url.protocol === "http:") &&
      POSTER_HOSTS.has(url.hostname) &&
      ALLOWED_IMAGE_PATHS.some((pattern) => pattern.test(url.pathname))
    ) {
      url.protocol = "https:";
      return url;
    }
    return null;
  } catch {
    return null;
  }
}

/** Keyed by the upstream URL only, like the Worker: `size` is validated but does not change the image. */
/** @param {URL} upstreamUrl */
export function imageCacheKey(upstreamUrl) {
  const key = new URL(CACHE_KEY_BASE);
  key.searchParams.set("url", upstreamUrl.toString());
  return new Request(key.toString(), { method: "GET" });
}

/** @param {Response} response @param {"hit" | "miss"} source */
function tagged(response, source) {
  const result = new Response(response.body, response);
  result.headers.set(SOURCE_HEADER, `snippet-${source}`);
  return result;
}

export default {
  /** @param {Request} request */
  async fetch(request) {
    if (request.method !== "GET") return fetch(request);
    if (!isAllowedImageReferer(request.headers.get("Referer"))) {
      return new Response("Forbidden", { status: 403 });
    }
    const url = new URL(request.url);
    const upstreamUrl = parseAllowedPosterUrl(url.searchParams.get("url"));
    // Invalid input: let the Worker answer with its JSON error.
    if (!upstreamUrl || !IMAGE_VARIANTS.has(url.searchParams.get("size") ?? "")) {
      return fetch(request);
    }

    const cache = caches.default;
    const cacheKey = imageCacheKey(upstreamUrl);
    const cached = await cache.match(cacheKey);
    if (cached) return tagged(cached, "hit");

    let upstream;
    try {
      upstream = await fetch(upstreamUrl.toString(), {
        cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": 2592000, 404: 3600 } },
      });
    } catch {
      upstream = undefined;
    }
    // Upstream failures keep the Worker's 503 + Retry-After semantics.
    if (!upstream || !upstream.ok) return fetch(request);

    const headers = new Headers({ "Cache-Control": IMAGE_CACHE_CONTROL });
    const contentType = upstream.headers.get("Content-Type");
    if (contentType) headers.set("Content-Type", contentType);
    const response = new Response(upstream.body, { headers });
    await cache.put(cacheKey, response.clone());
    return tagged(response, "miss");
  },
};
