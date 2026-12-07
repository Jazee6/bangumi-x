import { inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import type { D1Database, R2Bucket } from "@cloudflare/workers-types";

import { posterMirror } from "./db/schema";
import { parseProxiedPosterSourceUrl } from "./poster";

const LOOKUP_CHUNK_SIZE = 90;
const MAX_MIRROR_BYTES = 2 * 1024 * 1024;
const MAX_MIRROR_PER_REQUEST = 4;

const IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

export interface PosterMirrorRepository {
  findMany(sourceUrls: readonly string[]): Promise<Map<string, string>>;
  record(sourceUrl: string, objectKey: string, mirroredAt: Date): Promise<void>;
}

export function createMemoryPosterMirrorRepository(): PosterMirrorRepository {
  const entries = new Map<string, string>();
  return {
    async findMany(sourceUrls) {
      const matched = new Map<string, string>();
      for (const sourceUrl of sourceUrls) {
        const key = entries.get(sourceUrl);
        if (key) matched.set(sourceUrl, key);
      }
      return matched;
    },
    async record(sourceUrl, objectKey) {
      if (!entries.has(sourceUrl)) entries.set(sourceUrl, objectKey);
    },
  };
}

export function createD1PosterMirrorRepository(database: D1Database): PosterMirrorRepository {
  const db = drizzle(database);
  return {
    async findMany(sourceUrls) {
      const unique = [...new Set(sourceUrls)];
      if (unique.length === 0) return new Map();
      const queries = Array.from(
        { length: Math.ceil(unique.length / LOOKUP_CHUNK_SIZE) },
        (_, index) =>
          db
            .select({
              sourceUrl: posterMirror.sourceUrl,
              objectKey: posterMirror.objectKey,
            })
            .from(posterMirror)
            .where(
              inArray(
                posterMirror.sourceUrl,
                unique.slice(index * LOOKUP_CHUNK_SIZE, (index + 1) * LOOKUP_CHUNK_SIZE),
              ),
            ),
      );
      const rows = (await Promise.all(queries)).flat();
      return new Map(rows.map((row) => [row.sourceUrl, row.objectKey]));
    },
    async record(sourceUrl, objectKey, mirroredAt) {
      await db
        .insert(posterMirror)
        .values({ sourceUrl, objectKey, mirroredAt })
        .onConflictDoNothing({ target: posterMirror.sourceUrl });
    },
  };
}

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function normalizedBaseUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

export function formatPublicMediaUrl(
  mediaPublicUrl: string | undefined,
  objectKey: string,
): string | null {
  const base = normalizedBaseUrl(mediaPublicUrl);
  if (!base) return null;
  return `${base}/${objectKey.replace(/^\/+/, "")}`;
}

export interface ResolvePosterMirrorOptions {
  mediaPublicUrl?: string;
  bucket?: R2Bucket;
  repository?: PosterMirrorRepository;
  fetch: (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
  now: () => Date;
  waitUntil?: (promise: Promise<unknown>) => void;
  /** Only hot seed collections (schedule, annual popular, current rankings) should trigger new R2 writes. */
  mirrorMissing?: boolean;
}

const inFlightMirrors = new Set<string>();

async function mirrorCoverToR2(
  sourceUrl: string,
  bucket: R2Bucket,
  repository: PosterMirrorRepository,
  fetcher: ResolvePosterMirrorOptions["fetch"],
  now: Date,
) {
  if (inFlightMirrors.has(sourceUrl)) return;
  inFlightMirrors.add(sourceUrl);
  try {
    const response = await fetcher(sourceUrl, {
      cf: { cacheEverything: true, cacheTtl: 2592000 },
    } as RequestInit);
    if (!response.ok) return;
    const rawContentType = response.headers
      .get("Content-Type")
      ?.split(";")[0]
      ?.trim()
      .toLowerCase();
    const extension = rawContentType ? IMAGE_EXTENSIONS[rawContentType] : undefined;
    if (!rawContentType || !extension) return;
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength <= 0 || bytes.byteLength > MAX_MIRROR_BYTES) return;
    const digest = await sha256Hex(sourceUrl);
    const objectKey = `covers/${digest}.${extension}`;
    await bucket.put(objectKey, bytes, {
      httpMetadata: {
        contentType: rawContentType,
        cacheControl: "public, max-age=31536000, immutable",
      },
    });
    await repository.record(sourceUrl, objectKey, now);
  } catch {
    // Mirror failures fall back transparently to the /images proxy.
  } finally {
    inFlightMirrors.delete(sourceUrl);
  }
}

/**
 * Rewrites already-mirrored poster proxy URLs to the R2 public custom domain (0 Worker calls) and,
 * for hot seed endpoints, asynchronously mirrors up to 4 unmirrored covers into R2 in the background.
 */
export async function applyPosterMirrors<T extends { imageUrl: string | null }>(
  items: readonly T[],
  options: ResolvePosterMirrorOptions,
): Promise<T[]> {
  const base = normalizedBaseUrl(options.mediaPublicUrl);
  if (!base || !options.repository || items.length === 0) {
    return items as T[];
  }

  const parsed = items.map((item) => parseProxiedPosterSourceUrl(item.imageUrl));
  const uniqueSources = [...new Set(parsed.filter((url): url is string => url !== null))];
  if (uniqueSources.length === 0) return items as T[];

  let mirrored: Map<string, string>;
  try {
    mirrored = await options.repository.findMany(uniqueSources);
  } catch {
    return items as T[];
  }

  if (options.mirrorMissing && options.bucket) {
    const missing = uniqueSources
      .filter((sourceUrl) => !mirrored.has(sourceUrl) && !inFlightMirrors.has(sourceUrl))
      .slice(0, MAX_MIRROR_PER_REQUEST);
    if (missing.length > 0) {
      const bucket = options.bucket;
      const repository = options.repository;
      const now = options.now();
      const task = Promise.allSettled(
        missing.map((sourceUrl) =>
          mirrorCoverToR2(sourceUrl, bucket, repository, options.fetch, now),
        ),
      ).then(() => undefined);
      if (options.waitUntil) options.waitUntil(task);
      else await task;
    }
  }

  return items.map((item, index) => {
    const sourceUrl = parsed[index];
    if (!sourceUrl) return item;
    const objectKey = mirrored.get(sourceUrl);
    if (!objectKey) return item;
    return { ...item, imageUrl: `${base}/${objectKey}` };
  });
}
