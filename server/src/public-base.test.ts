import { describe, expect, test } from "vitest";

import { publicApiBase } from "./public-base";

describe("publicApiBase", () => {
  test("uses SERVER_URL with its path on the unified Web host", () => {
    expect(publicApiBase("https://bgmx.jaze.top/schedule", "https://bgmx.jaze.top/api")).toBe(
      "https://bgmx.jaze.top/api",
    );
    expect(publicApiBase("https://bgmx.jaze.top/schedule", "https://bgmx.jaze.top/api/")).toBe(
      "https://bgmx.jaze.top/api",
    );
  });

  test("keeps the request origin on other hosts", () => {
    expect(publicApiBase("https://s.bgmx.jaze.top/schedule", "https://bgmx.jaze.top/api")).toBe(
      "https://s.bgmx.jaze.top",
    );
    expect(publicApiBase("http://localhost:8787/schedule", "http://localhost:8787")).toBe(
      "http://localhost:8787",
    );
    expect(publicApiBase("http://localhost/schedule")).toBe("http://localhost");
    expect(publicApiBase("http://localhost/schedule", "not a url")).toBe("http://localhost");
  });
});
