import type { Context, MiddlewareHandler } from "hono";
import { cache } from "hono/cache";

type CacheOptions = Omit<Parameters<typeof cache>[0], "wait">;

function hasExecutionContext(context: Context): boolean {
  try {
    return Boolean(context.executionCtx);
  } catch {
    return false;
  }
}

/**
 * Wraps `hono/cache` to use non-blocking `waitUntil` caching whenever Cloudflare's
 * ExecutionContext is available (production Workers) and falls back to `wait: true`
 * in unit tests invoked without an ExecutionContext.
 */
export function edgeCache(options: CacheOptions): MiddlewareHandler {
  const nonBlocking = cache({ ...options, wait: false });
  const blocking = cache({ ...options, wait: true });
  return (context, next) =>
    hasExecutionContext(context) ? nonBlocking(context, next) : blocking(context, next);
}
