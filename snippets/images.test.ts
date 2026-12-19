import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

import snippet, {
  imageCacheKey,
  isAllowedImageReferer,
  parseAllowedPosterUrl,
  SOURCE_HEADER,
} from "./images.js";

const COVER = "https://lain.bgm.tv/r/400/pic/cover/l/ab/cd/1_x.jpg";
const imageUrl = (url = COVER, size = "common") =>
  `https://bgmx.jaze.top/api/images?url=${encodeURIComponent(url)}&size=${size}`;

class MemoryCache {
  store = new Map<string, Response>();
  async match(request: Request) {
    return this.store.get(request.url)?.clone();
  }
  async put(request: Request, response: Response) {
    this.store.set(request.url, new Response(await response.arrayBuffer(), response));
  }
}

const realFetch = globalThis.fetch;
const realCaches = (globalThis as { caches?: unknown }).caches;
let cache: MemoryCache;
let fetchMock: ReturnType<typeof mock>;

beforeEach(() => {
  cache = new MemoryCache();
  (globalThis as { caches?: unknown }).caches = { default: cache };
  fetchMock = mock(async (input: Request | string) => {
    const url = typeof input === "string" ? input : input.url;
    if (url.startsWith("https://lain.bgm.tv/")) {
      return new Response("jpeg", {
        headers: { "Content-Type": "image/jpeg", "Set-Cookie": "a=b" },
      });
    }
    return new Response("worker", { status: 299 });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  (globalThis as { caches?: unknown }).caches = realCaches;
});

describe("images snippet", () => {
  test("fetches the upstream on a miss and serves the next request from cache", async () => {
    const first = await snippet.fetch(new Request(imageUrl()));
    expect(first.status).toBe(200);
    expect(first.headers.get(SOURCE_HEADER)).toBe("snippet-miss");
    expect(first.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    expect(first.headers.get("Content-Type")).toBe("image/jpeg");
    expect(first.headers.has("Set-Cookie")).toBe(false);
    expect(await first.text()).toBe("jpeg");

    const second = await snippet.fetch(new Request(imageUrl(COVER, "large")));
    expect(second.headers.get(SOURCE_HEADER)).toBe("snippet-hit");
    expect(await second.text()).toBe("jpeg");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  test("rejects foreign referers before touching the cache", async () => {
    const response = await snippet.fetch(
      new Request(imageUrl(), { headers: { Referer: "https://evil.example/" } }),
    );
    expect(response.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  test("forwards invalid input and upstream failures to the Worker", async () => {
    expect(
      await (
        await snippet.fetch(new Request(imageUrl("https://evil.example/pic/cover/x.jpg")))
      ).text(),
    ).toBe("worker");
    expect(await (await snippet.fetch(new Request(imageUrl(COVER, "huge")))).text()).toBe("worker");

    fetchMock.mockImplementation(async (input: Request | string) =>
      typeof input === "string"
        ? new Response("gone", { status: 502 })
        : new Response("worker", { status: 299 }),
    );
    const failed = await snippet.fetch(new Request(imageUrl()));
    expect(await failed.text()).toBe("worker");
    expect(cache.store.size).toBe(0);
  });

  test("forwards non-GET requests", async () => {
    const response = await snippet.fetch(new Request(imageUrl(), { method: "HEAD" }));
    expect(response.status).toBe(299);
  });
});

describe("helpers", () => {
  test("referer rules match the Worker", () => {
    expect(isAllowedImageReferer(null)).toBe(true);
    expect(isAllowedImageReferer("https://bgmx.jaze.top/subjects/1")).toBe(true);
    expect(isAllowedImageReferer("https://s.bgmx.jaze.top/")).toBe(true);
    expect(isAllowedImageReferer("https://servicewechat.com/wx/1/page-frame.html")).toBe(true);
    expect(isAllowedImageReferer("https://jaze.top/")).toBe(false);
    expect(isAllowedImageReferer("not a url")).toBe(false);
  });

  test("poster URLs are whitelisted and upgraded to https", () => {
    expect(parseAllowedPosterUrl("http://lain.bgm.tv/pic/crt/l/1.jpg")?.toString()).toBe(
      "https://lain.bgm.tv/pic/crt/l/1.jpg",
    );
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/pic/user/1.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("https://example.com/pic/cover/1.jpg")).toBeNull();
  });

  test("cache keys ignore size and live outside served paths", () => {
    const key = imageCacheKey(new URL(COVER));
    expect(new URL(key.url).pathname).toBe("/__snippets/images");
    expect(new URL(key.url).searchParams.get("url")).toBe(COVER);
  });
});
