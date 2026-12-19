import { ApiError } from "../api-error";
import { edgeCache } from "../edge-cache";
import { parseAllowedPosterUrl, parseImageVariant } from "../poster";
import type { AnonymousApp, AnonymousKit } from "./kit";

// Production GETs on the Web host are answered by snippets/images.js before reaching here (ADR 0023);
// keep its Referer and cache rules in sync with this route.
const IMAGE_CACHE_CONTROL = "public, max-age=31536000, immutable";

function isAllowedImageReferer(referer: string | undefined, webOrigin: string): boolean {
  if (!referer) return true;
  try {
    const refererHost = new URL(referer).hostname.toLowerCase();
    const webHost = new URL(webOrigin).hostname.toLowerCase();
    if (refererHost === webHost || refererHost.endsWith(`.${webHost}`)) return true;
    if (refererHost === "servicewechat.com" || refererHost.endsWith(".servicewechat.com")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function registerImageRoutes(app: AnonymousApp, kit: AnonymousKit) {
  const { runtime, upstreamError } = kit;

  async function loadImage(upstreamUrl: URL): Promise<Response> {
    let upstreamResponse: Response;
    try {
      upstreamResponse = await runtime.fetch(upstreamUrl, {
        cf: {
          cacheEverything: true,
          cacheTtlByStatus: { "200-299": 2592000, 404: 3600 },
        },
      } as RequestInit);
    } catch {
      throw upstreamError("IMAGE_UPSTREAM_ERROR");
    }
    if (!upstreamResponse.ok) {
      throw upstreamError("IMAGE_UPSTREAM_ERROR");
    }

    const headers = new Headers();
    const contentType = upstreamResponse.headers.get("Content-Type");
    if (contentType) {
      headers.set("Content-Type", contentType);
    }
    headers.set("Cache-Control", IMAGE_CACHE_CONTROL);
    return new Response(upstreamResponse.body, { headers });
  }

  app.get(
    "/images",
    async (context, next) => {
      if (!isAllowedImageReferer(context.req.header("Referer"), context.env.WEB_ORIGIN)) {
        return new Response("Forbidden", { status: 403 });
      }
      return next();
    },
    edgeCache({
      cacheName: "images",
      cacheControl: IMAGE_CACHE_CONTROL,
      cacheableStatusCodes: [200],
      keyGenerator: (context) => {
        const upstreamUrl = parseAllowedPosterUrl(context.req.query("url"));
        if (!upstreamUrl) return context.req.url;
        const keyUrl = new URL("/images", context.req.url);
        keyUrl.searchParams.set("url", upstreamUrl.toString());
        return keyUrl.toString();
      },
    }),
    async (context) => {
      const upstreamUrl = parseAllowedPosterUrl(context.req.query("url"));
      const variant = parseImageVariant(context.req.query("size"));
      if (!upstreamUrl || !variant) {
        throw new ApiError(400, { code: "INVALID_IMAGE_URL", message: "图片地址无效。" });
      }
      return loadImage(upstreamUrl);
    },
  );
}
