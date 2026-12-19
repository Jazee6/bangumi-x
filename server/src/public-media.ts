function normalizedBaseUrl(value: string | undefined): string | null {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  try {
    return new URL(trimmed).toString().replace(/\/+$/, "");
  } catch {
    return null;
  }
}

/** Public URL of an object in the R2 media bucket (`MEDIA_PUBLIC_URL`), or null when it is not configured. */
export function formatPublicMediaUrl(
  mediaPublicUrl: string | undefined,
  objectKey: string,
): string | null {
  const base = normalizedBaseUrl(mediaPublicUrl);
  if (!base) return null;
  return `${base}/${objectKey.replace(/^\/+/, "")}`;
}
