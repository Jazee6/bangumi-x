/**
 * Absolute base for links the Server hands out, such as the image proxy and stored avatars.
 *
 * On the Web host the API lives under `SERVER_URL`'s path (`https://bgmx.jaze.top/api`), which the
 * request URL no longer carries once the Worker entry strips it; any other host (the legacy
 * `s.bgmx.jaze.top` alias, local dev, tests) serves the API at its root. See ADR 0022.
 */
export function publicApiBase(requestUrl: string, serverUrl?: string): string {
  const request = new URL(requestUrl);
  if (serverUrl) {
    try {
      const configured = new URL(serverUrl);
      if (configured.origin === request.origin) {
        return `${configured.origin}${configured.pathname.replace(/\/+$/, "")}`;
      }
    } catch {
      // A malformed SERVER_URL falls back to the request origin.
    }
  }
  return request.origin;
}
