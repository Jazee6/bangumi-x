import { AsyncLocalStorage } from "node:async_hooks";

export type ServerFetcher = (request: Request) => Promise<Response>;

const serverFetcherStorage = new AsyncLocalStorage<ServerFetcher>();

export function runWithServerFetcher<T>(fetcher: ServerFetcher, callback: () => T): T {
  return serverFetcherStorage.run(fetcher, callback);
}

export function fetchWithServerContext(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const fetcher = serverFetcherStorage.getStore();
  if (!fetcher) {
    return globalThis.fetch(input, init);
  }
  const request = input instanceof Request && !init ? input : new Request(input, init);
  return fetcher(request);
}
