import tanstackHandler from "@tanstack/react-start/server-entry";
import serverApp from "server";

import { createMergedWorkerHandler } from "@/lib/worker-entry";

/** Injected by `define` in vite.config.ts. */
declare const __BUILD_ID__: string;

export default createMergedWorkerHandler({
  serverApp,
  webHandler: tanstackHandler,
  buildId: __BUILD_ID__,
  isDev: import.meta.env.DEV,
});
