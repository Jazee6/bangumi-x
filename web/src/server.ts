import tanstackHandler from "@tanstack/react-start/server-entry";
import serverApp from "server";

import { createMergedWorkerHandler } from "@/lib/worker-entry";

export default createMergedWorkerHandler({
  serverApp,
  webHandler: tanstackHandler,
  isDev: import.meta.env.DEV,
});
