import { describe, expect, test, vi } from "vitest";
import type { R2Bucket } from "@cloudflare/workers-types";

import { createApp } from "./index";
import { applyPosterMirrors, createMemoryPosterMirrorRepository } from "./poster-mirror";

describe("poster mirroring and image proxy hardening", () => {
  test("mirrors hot covers into R2 and rewrites subsequent reads to MEDIA_PUBLIC_URL", async () => {
    const stored = new Map<string, ArrayBuffer>();
    const bucket = {
      put: vi.fn(async (key: string, value: ArrayBuffer) => {
        stored.set(key, value);
        return null;
      }),
    } as unknown as R2Bucket;
    const repository = createMemoryPosterMirrorRepository();
    const fetch = vi.fn(
      async () =>
        new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        }),
    );

    const proxied =
      "https://s.bgmx.jaze.top/images?url=https%3A%2F%2Flain.bgm.tv%2Fpic%2Fcover%2Fl%2F1.jpg&size=large";
    const first = await applyPosterMirrors([{ id: 1, imageUrl: proxied }], {
      mediaPublicUrl: "https://m.bgmx.jaze.top",
      bucket,
      repository,
      fetch,
      now: () => new Date("2026-03-01T00:00:00Z"),
      mirrorMissing: true,
    });
    expect(first[0]?.imageUrl).toBe(proxied);
    expect(stored.size).toBe(1);

    const second = await applyPosterMirrors([{ id: 1, imageUrl: proxied }], {
      mediaPublicUrl: "https://m.bgmx.jaze.top",
      bucket,
      repository,
      fetch,
      now: () => new Date("2026-03-01T01:00:00Z"),
      mirrorMissing: false,
    });
    expect(second[0]?.imageUrl).toMatch(
      /^https:\/\/m\.bgmx\.jaze\.top\/covers\/[a-f0-9]{64}\.jpg$/,
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  test("blocks third-party hotlink Referer on /images while allowing empty, WEB_ORIGIN, and WeChat", async () => {
    const upstream = vi.fn(
      async () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { "Content-Type": "image/jpeg" },
        }),
    );
    const app = createApp({ fetch: upstream, now: () => new Date("2026-03-01T00:00:00Z") });
    const bindings = { WEB_ORIGIN: "https://bgmx.jaze.top" };
    const path = "/images?url=https%3A%2F%2Flain.bgm.tv%2Fpic%2Fcover%2Fl%2F42.jpg&size=large";

    const blocked = await app.request(
      path,
      { headers: { Referer: "https://evil.example.com/page" } },
      bindings,
    );
    expect(blocked.status).toBe(403);
    expect(upstream).not.toHaveBeenCalled();

    for (const referer of [
      undefined,
      "https://bgmx.jaze.top/subjects/42",
      "https://servicewechat.com/wx02ce91659b1acef4/1/page-frame.html",
    ]) {
      const response = await app.request(
        path,
        referer ? { headers: { Referer: referer } } : {},
        bindings,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toBe("public, max-age=31536000, immutable");
    }
  });
});
