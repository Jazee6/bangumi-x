import { createIsomorphicFn } from "@tanstack/react-start";
import { SSR_REQUEST_HEADER } from "share";

import { fetchWithServerContext } from "@/lib/server-fetch-context";

/**
 * SSR requests are marked so Server never counts them as visits (ADR 0014) and, inside the merged
 * production Cloudflare Worker, are dispatched in-process to the Hono Server handler (ADR 0017).
 */
export const fetchServer = createIsomorphicFn()
  .server((url: URL, init?: RequestInit): Promise<Response> => {
    const headers = new Headers(init?.headers);
    headers.set(SSR_REQUEST_HEADER, "1");
    return fetchWithServerContext(url, { ...init, headers });
  })
  .client((url: URL, init?: RequestInit): Promise<Response> => fetch(url, init));
