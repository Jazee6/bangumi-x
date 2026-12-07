const DEFAULT_SERVER_URL = import.meta.env.DEV
  ? "http://localhost:8787"
  : "https://s.bgmx.jaze.top";

export const serverUrl = import.meta.env.VITE_SERVER_URL || DEFAULT_SERVER_URL;
