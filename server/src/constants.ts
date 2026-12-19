import packageJson from "../../package.json";

/**
 * Former dedicated API host, kept as an alias for clients released before the API moved under
 * `https://bgmx.jaze.top/api`, and still the prefix of avatar URLs stored back then (ADR 0022).
 */
export const LEGACY_SERVER_URL = "https://s.bgmx.jaze.top";

export const BANGUMI_USER_AGENT = `Jazee6/${packageJson.name}/${packageJson.version}`;
