import { describe, expect, test } from "vitest";

import { sharedCookieDomain } from "./auth";
import { createApp } from "./index";
import { resolveAvatarPublicUrl } from "./mini-identity";

describe("API on the Web host (ADR 0022)", () => {
  test("keeps the session hint on the parent domain once the API shares the Web host", () => {
    expect(sharedCookieDomain("https://bgmx.jaze.top", "https://bgmx.jaze.top/api")).toEqual({
      domain: ".bgmx.jaze.top",
      secure: true,
    });
    expect(sharedCookieDomain("https://bgmx.jaze.top", "https://s.bgmx.jaze.top")).toEqual({
      domain: ".bgmx.jaze.top",
      secure: true,
    });
    expect(sharedCookieDomain("http://localhost:3000", "http://localhost:8787")).toEqual({
      secure: false,
    });
    expect(sharedCookieDomain("http://127.0.0.1:3000", "http://127.0.0.1:8787")).toEqual({
      secure: false,
    });
  });

  test("serves avatars stored under either the legacy or the current API base from R2", () => {
    const bindings = {
      SERVER_URL: "https://bgmx.jaze.top/api",
      MEDIA_PUBLIC_URL: "https://m.bgmx.jaze.top",
    };
    const file = "0123456789abcdef0123456789abcdef.webp";
    for (const base of ["https://s.bgmx.jaze.top", "https://bgmx.jaze.top/api"]) {
      expect(resolveAvatarPublicUrl(`${base}/mini/avatars/${file}`, bindings)).toBe(
        `https://m.bgmx.jaze.top/avatars/${file}`,
      );
    }
    expect(resolveAvatarPublicUrl("https://example.test/a.webp", bindings)).toBe(
      "https://example.test/a.webp",
    );
  });

  test("accepts same-origin account link status reads that carry no Origin header", async () => {
    const app = createApp();
    const bindings = {
      BGM_API_URL: "https://api.example.test",
      WEB_ORIGIN: "https://bgmx.jaze.top",
      SERVER_URL: "https://bgmx.jaze.top/api",
    };
    const path = "https://bgmx.jaze.top/mini/account-links/web/token";
    const sameOrigin = await app.request(
      path,
      { headers: { "Sec-Fetch-Site": "same-origin" } },
      bindings,
    );
    expect(sameOrigin.status).not.toBe(403);

    const crossSite = await app.request(
      path,
      { headers: { "Sec-Fetch-Site": "cross-site" } },
      bindings,
    );
    expect(crossSite.status).toBe(403);
    const legacyHost = await app.request(
      "https://s.bgmx.jaze.top/mini/account-links/web/token",
      { headers: { "Sec-Fetch-Site": "same-origin" } },
      bindings,
    );
    expect(legacyHost.status).toBe(403);
  });
});
