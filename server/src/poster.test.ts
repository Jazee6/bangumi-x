import { describe, expect, test } from "vitest";

import {
  getProxiedEntityImageUrl,
  getProxiedImageUrl,
  parseAllowedPosterUrl,
  parseProxiedPosterSourceUrl,
} from "./poster";

describe("parseAllowedPosterUrl", () => {
  test("accepts https lain.bgm.tv cover URLs including resized paths", () => {
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg")).toEqual(
      new URL("https://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg"),
    );
    expect(
      parseAllowedPosterUrl("https://lain.bgm.tv/r/400/pic/cover/l/ce/e2/456080_C4q4C.jpg"),
    ).toEqual(new URL("https://lain.bgm.tv/r/400/pic/cover/l/ce/e2/456080_C4q4C.jpg"));
  });

  test("upgrades http poster URLs to https", () => {
    expect(parseAllowedPosterUrl("http://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg")).toEqual(
      new URL("https://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg"),
    );
    expect(
      parseAllowedPosterUrl("http://bgmimg.anibt.net/pic/cover/c/ce/e2/456080_C4q4C.jpg"),
    ).toEqual(new URL("https://bgmimg.anibt.net/pic/cover/c/ce/e2/456080_C4q4C.jpg"));
  });

  test("accepts exact character and person image paths", () => {
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/pic/crt/l/ab/cd/42_crt.jpg")).toEqual(
      new URL("https://lain.bgm.tv/pic/crt/l/ab/cd/42_crt.jpg"),
    );
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/r/400/pic/crt/l/ab/cd/42_prsn.jpg")).toEqual(
      new URL("https://lain.bgm.tv/r/400/pic/crt/l/ab/cd/42_prsn.jpg"),
    );
  });

  test("rejects other hosts, protocols, and paths", () => {
    expect(parseAllowedPosterUrl("https://example.com/pic/cover/l/cover.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/avatar/cover.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/pic/icon/42.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/pic/crt-evil/42.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/r/x/pic/cover/l/42.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("https://lain.bgm.tv/r/x/pic/crt/l/42.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("ftp://lain.bgm.tv/pic/cover/l/cover.jpg")).toBeNull();
    expect(parseAllowedPosterUrl("not a url")).toBeNull();
    expect(parseAllowedPosterUrl(123)).toBeNull();
  });
});

describe("getProxiedImageUrl", () => {
  test("keeps the /api path of the unified Web host and reads both proxy paths back", () => {
    const proxied = getProxiedImageUrl(
      "https://lain.bgm.tv/pic/crt/l/cb/78/197324_crt_xGSFg.jpg",
      "https://bgmx.jaze.top/api",
    );
    expect(proxied).toBe(
      "https://bgmx.jaze.top/api/images?url=https%3A%2F%2Flain.bgm.tv%2Fpic%2Fcrt%2Fl%2Fcb%2F78%2F197324_crt_xGSFg.jpg&size=large",
    );
    const source = "https://lain.bgm.tv/pic/crt/l/cb/78/197324_crt_xGSFg.jpg";
    expect(parseProxiedPosterSourceUrl(proxied)).toBe(source);
    expect(
      parseProxiedPosterSourceUrl(
        `https://s.bgmx.jaze.top/images?url=${encodeURIComponent(source)}&size=large`,
      ),
    ).toBe(source);
    expect(
      parseProxiedPosterSourceUrl(`https://bgmx.jaze.top/other?url=${encodeURIComponent(source)}`),
    ).toBeNull();
  });

  test("resizes subject large cover URLs by variant while leaving legacy covers and portraits untouched", () => {
    expect(
      getProxiedImageUrl(
        "http://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg",
        "https://server.example.test",
        "common",
      ),
    ).toBe(
      "https://server.example.test/images?url=https%3A%2F%2Flain.bgm.tv%2Fr%2F400%2Fpic%2Fcover%2Fl%2Fce%2Fe2%2F456080_C4q4C.jpg&size=common",
    );
    expect(
      getProxiedImageUrl(
        "https://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg",
        "https://server.example.test",
        "large",
      ),
    ).toBe(
      "https://server.example.test/images?url=https%3A%2F%2Flain.bgm.tv%2Fr%2F600%2Fpic%2Fcover%2Fl%2Fce%2Fe2%2F456080_C4q4C.jpg&size=large",
    );
    expect(
      getProxiedImageUrl(
        "https://lain.bgm.tv/r/400/pic/cover/l/ce/e2/456080_C4q4C.jpg",
        "https://server.example.test",
        "large",
      ),
    ).toBe(
      "https://server.example.test/images?url=https%3A%2F%2Flain.bgm.tv%2Fr%2F600%2Fpic%2Fcover%2Fl%2Fce%2Fe2%2F456080_C4q4C.jpg&size=large",
    );
    expect(
      getProxiedEntityImageUrl(
        {
          large: "http://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg",
          common: "http://lain.bgm.tv/pic/cover/c/ce/e2/456080_C4q4C.jpg",
        },
        "https://server.example.test",
        "common",
      ),
    ).toBe(
      "https://server.example.test/images?url=https%3A%2F%2Flain.bgm.tv%2Fr%2F400%2Fpic%2Fcover%2Fl%2Fce%2Fe2%2F456080_C4q4C.jpg&size=common",
    );
    expect(
      getProxiedEntityImageUrl(
        {
          large: "https://lain.bgm.tv/pic/cover/l/ce/e2/456080_C4q4C.jpg",
          common: "https://lain.bgm.tv/r/400/pic/cover/l/ce/e2/456080_C4q4C.jpg",
        },
        "https://server.example.test",
        "large",
      ),
    ).toBe(
      "https://server.example.test/images?url=https%3A%2F%2Flain.bgm.tv%2Fr%2F600%2Fpic%2Fcover%2Fl%2Fce%2Fe2%2F456080_C4q4C.jpg&size=large",
    );
    expect(
      getProxiedImageUrl(
        "https://lain.bgm.tv/pic/cover/c/cover.jpg",
        "https://server.example.test",
        "common",
      ),
    ).toBe(
      "https://server.example.test/images?url=https%3A%2F%2Flain.bgm.tv%2Fpic%2Fcover%2Fc%2Fcover.jpg&size=common",
    );
    expect(
      getProxiedImageUrl(
        "https://lain.bgm.tv/pic/crt/l/ab/cd/42_crt.jpg",
        "https://server.example.test",
      ),
    ).toBe(
      "https://server.example.test/images?url=https%3A%2F%2Flain.bgm.tv%2Fpic%2Fcrt%2Fl%2Fab%2Fcd%2F42_crt.jpg&size=large",
    );
  });
});
