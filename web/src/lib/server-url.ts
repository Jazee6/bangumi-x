const DEFAULT_SERVER_URL = import.meta.env.DEV
  ? "http://localhost:8787"
  : "https://bgmx.jaze.top/api";

/** Public API base; in production it is a path on the Web host (ADR 0022). */
export const serverUrl = (import.meta.env.VITE_SERVER_URL || DEFAULT_SERVER_URL).replace(
  /\/+$/,
  "",
);

/** Joins an API path onto the base, keeping the base's own path such as `/api`. */
export function apiUrl(path: string): URL {
  return new URL(`${serverUrl}${path}`);
}

/** Better Auth serves its fixed `/api/auth` base path on the API origin. */
export const authBaseUrl = new URL(serverUrl).origin;
