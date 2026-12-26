import packageJson from "../../package.json";

/**
 * Former dedicated API host, retired on 2026-12-26. It no longer resolves, but avatar URLs stored
 * before the API moved under `https://bgmx.jaze.top/api` still carry it as a prefix (ADR 0022).
 */
export const LEGACY_SERVER_URL = "https://s.bgmx.jaze.top";

export const BANGUMI_USER_AGENT = `Jazee6/${packageJson.name}/${packageJson.version}`;
