import { isRecord } from "./validation";

const POSTER_HOSTS = new Set(["lain.bgm.tv", "bgmimg.anibt.net"]);
const ALLOWED_IMAGE_PATHS = [/^(?:\/r\/\d+)?\/pic\/cover\//, /^(?:\/r\/\d+)?\/pic\/crt\//];
const COVER_LARGE_PATH = /^(?:\/r\/\d+)?\/pic\/cover\/l\/(.+)$/;

export const IMAGE_VARIANTS = ["grid", "common", "large"] as const;
export type ImageVariant = (typeof IMAGE_VARIANTS)[number];

export const COVER_RESIZE_WIDTHS: Record<ImageVariant, number> = {
  grid: 100,
  common: 400,
  large: 600,
};

const VARIANT_FALLBACKS: Record<ImageVariant, readonly string[]> = {
  grid: ["grid", "small", "common", "medium", "large"],
  common: ["common", "medium", "large", "small", "grid"],
  large: ["large", "common", "medium", "small", "grid"],
};

export function parseImageVariant(value: unknown): ImageVariant | null {
  return typeof value === "string" && IMAGE_VARIANTS.includes(value as ImageVariant)
    ? (value as ImageVariant)
    : null;
}

export function getProxiedEntityImageUrl(
  value: unknown,
  workerOrigin: string,
  variant: ImageVariant = "large",
): string | null {
  if (!isRecord(value)) return null;

  // Bangumi /calendar 的 common/medium/small 仍指向 150px/100px 老静态图，
  // 优先从 /pic/cover/l/ 源图经 /r/{width}/ 统一缩放，确保所有列表与 v0 保持同 URL。
  const largeCover = parseAllowedPosterUrl(value.large);
  if (largeCover && COVER_LARGE_PATH.test(largeCover.pathname)) {
    return getProxiedImageUrl(largeCover.toString(), workerOrigin, variant);
  }

  for (const size of VARIANT_FALLBACKS[variant]) {
    const proxyUrl = getProxiedImageUrl(value[size], workerOrigin, variant);
    if (proxyUrl) return proxyUrl;
  }

  return null;
}

function normalizeCoverUrl(url: URL, variant: ImageVariant): URL {
  const match = COVER_LARGE_PATH.exec(url.pathname);
  if (!match) return url;
  const normalized = new URL(url.toString());
  normalized.pathname = `/r/${COVER_RESIZE_WIDTHS[variant]}/pic/cover/l/${match[1]}`;
  return normalized;
}

export function getProxiedImageUrl(
  value: unknown,
  workerOrigin: string,
  variant: ImageVariant = "large",
): string | null {
  const upstreamUrl = parseAllowedPosterUrl(value);
  if (!upstreamUrl) return null;
  const proxyUrl = new URL("/images", workerOrigin);
  proxyUrl.searchParams.set("url", normalizeCoverUrl(upstreamUrl, variant).toString());
  proxyUrl.searchParams.set("size", variant);
  return proxyUrl.toString();
}

export function parseProxiedPosterSourceUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    const parsed = new URL(value);
    if (parsed.pathname !== "/images") return null;
    const upstream = parseAllowedPosterUrl(parsed.searchParams.get("url"));
    return upstream ? upstream.toString() : null;
  } catch {
    return null;
  }
}

export function parseAllowedPosterUrl(value: unknown): URL | null {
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
