import { Hono } from "hono";

import { SSR_REQUEST_HEADER, type ApiErrorResponse } from "share";

import { ApiError } from "./api-error";
import { createAnonymousRoutes, type AnonymousRuntime } from "./anonymous-routes";
import { productionAuthBoundary, type AuthBoundary } from "./auth";
import { createD1BroadcastRepository } from "./broadcast";
import type { Bindings } from "./bindings";
import { createD1CollectionRepository, type CollectionRepository } from "./collections";
import { createD1DirectoryRepository } from "./directory";
import { createMiniIdentityRoutes } from "./mini-identity-routes";
import {
  MAINTENANCE_HEADER,
  maintenanceSlot,
  REQUEST_MAINTENANCE_SAMPLE_RATE,
  runRequestMaintenance,
} from "./maintenance";
import { createD1PosterMirrorRepository } from "./poster-mirror";
import { purgeExpiredRecords } from "./retention";
import { createStatefulRoutes } from "./stateful-routes";
import { createUpstreamClient } from "./upstream-client";

export type { Bindings } from "./bindings";

export interface RuntimeDependencies extends AnonymousRuntime {
  auth: AuthBoundary;
  collections: (bindings: Bindings) => CollectionRepository;
  random: () => number;
}

const defaultRuntime: RuntimeDependencies = {
  fetch: (input, init) => globalThis.fetch(input, init),
  now: () => new Date(),
  random: Math.random,
  auth: productionAuthBoundary,
  updateSubjectSnapshot: async (bindings, snapshot) => {
    if (!bindings.DB) return false;
    return createD1CollectionRepository(bindings.DB).refreshSnapshot(snapshot);
  },
  directory: (bindings) => (bindings.DB ? createD1DirectoryRepository(bindings.DB) : undefined),
  posterMirrors: (bindings) =>
    bindings.DB ? createD1PosterMirrorRepository(bindings.DB) : undefined,
  broadcasts: (bindings) => (bindings.DB ? createD1BroadcastRepository(bindings.DB) : undefined),
  collections: (bindings) => {
    if (!bindings.DB) throw new Error("The DB binding is not configured");
    return createD1CollectionRepository(bindings.DB);
  },
};

const MAINTENANCE_SAMPLE_PREFIXES = [
  "/schedule",
  "/discover/",
  "/rankings",
  "/subjects/",
  "/characters/",
  "/persons/",
  "/chapters/",
] as const;

function isMaintenanceSamplePath(pathname: string) {
  return MAINTENANCE_SAMPLE_PREFIXES.some((prefix) =>
    prefix.endsWith("/") ? pathname.startsWith(prefix) : pathname === prefix,
  );
}

export function createApp(overrides: Partial<RuntimeDependencies> = {}) {
  const merged = { ...defaultRuntime, ...overrides };
  const runtime = {
    ...merged,
    upstream: merged.upstream ?? createUpstreamClient(merged.fetch, merged.now),
  };
  const app = new Hono<{ Bindings: Bindings }>();
  let lastMaintenanceAttemptSlot = -1;

  app.onError((error, context) => {
    if (error instanceof ApiError) {
      return context.json<ApiErrorResponse>(error.toResponse(), error.status);
    }

    console.error("Unhandled server error", error);
    return context.json<ApiErrorResponse>(
      {
        code: "INTERNAL_SERVER_ERROR",
        message: "服务暂时不可用，请稍后重试。",
        retryable: true,
      },
      500,
    );
  });

  app.notFound((context) =>
    context.json<ApiErrorResponse>(
      { code: "NOT_FOUND", message: "请求的资源不存在。", retryable: false },
      404,
    ),
  );

  app.use("*", async (context, next) => {
    await next();
    const pathname = new URL(context.req.url).pathname;
    if (
      context.req.method !== "GET" ||
      !isMaintenanceSamplePath(pathname) ||
      !context.req.header("CF-Ray") ||
      // In-process SSR calls share the page render's 10 ms CPU budget, so only direct API hits
      // may carry the maintenance run (ADR 0017).
      context.req.header(SSR_REQUEST_HEADER) ||
      !context.env.DB
    ) {
      return;
    }

    const now = runtime.now();
    const currentSlot = maintenanceSlot(now);
    if (
      currentSlot === lastMaintenanceAttemptSlot ||
      runtime.random() >= REQUEST_MAINTENANCE_SAMPLE_RATE
    ) {
      return;
    }
    lastMaintenanceAttemptSlot = currentSlot;

    const database = context.env.DB;
    const task = runRequestMaintenance({
      directory: createD1DirectoryRepository(database),
      now,
      purgeExpiredRecords: () => purgeExpiredRecords(database, runtime.now()),
      request: async (path) =>
        app.request(
          path,
          { headers: { [MAINTENANCE_HEADER]: "1" } },
          context.env,
          context.executionCtx,
        ),
    }).catch(() => undefined);
    context.executionCtx.waitUntil(task);
  });

  app.route("/", createAnonymousRoutes(runtime));
  app.route("/", createStatefulRoutes(runtime));
  app.route("/", createMiniIdentityRoutes(runtime));
  return app;
}

const app = createApp();

export default app;
