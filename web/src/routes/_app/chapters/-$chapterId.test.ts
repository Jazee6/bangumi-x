import { expect, test } from "bun:test";

import { CACHE_CONTROL, CLIENT_SHELL_HEADERS, NOT_FOUND_HEADERS } from "@/lib/seo";

import { Route } from "./$chapterId";

type HeadResult = { meta: Array<Record<string, unknown>>; links: Array<Record<string, unknown>> };

const options = Route.options as unknown as {
  ssr: (context: unknown) => unknown;
  head: (context: unknown) => HeadResult;
  headers: (context: unknown) => Record<string, string> | undefined;
};
const params = { chapterId: "10" };
const loaded = { ssr: false, status: "success" };
const robots = (result: HeadResult) => result.meta.find((meta) => meta.name === "robots")?.content;

function chapterData(overrides: Record<string, unknown> = {}, nsfw = false) {
  const subject = { id: 42, title: "星际牛仔", type: "动画", nsfw };
  const chapter = {
    id: 10,
    subject,
    type: "本篇",
    sequence: 10,
    title: "冥王星航线",
    date: "1998-05-15",
    duration: "24m",
    summary: "这一话的精彩剧情介绍。",
    ...overrides,
  };
  return { chapter, subject };
}

test("renders a valid chapter ID on the client and an invalid one on the server", () => {
  expect(options.ssr({ params: { status: "success", value: { chapterId: "10" } } })).toBe(false);
  expect(
    options.ssr({ params: { status: "success", value: { chapterId: "nope" } } }),
  ).toBeUndefined();
});

test("the server shell stays indexable and a client-side 404 is noindexed", () => {
  const shell = { ssr: false, status: "pending" };
  expect(options.headers({ match: shell, params })).toEqual(CLIENT_SHELL_HEADERS);
  expect(robots(options.head({ match: shell, params }))).toBe("index, follow");

  const missing = { ssr: false, status: "notFound" };
  expect(options.headers({ match: missing, params })).toEqual(NOT_FOUND_HEADERS);
  expect(robots(options.head({ match: missing, params }))).toBe("noindex, nofollow");
});

test("a loaded qualified chapter is indexable with TVEpisode schema", () => {
  const loaderData = chapterData();
  expect(options.headers({ match: loaded, params, loaderData })).toEqual({
    "Cache-Control": CACHE_CONTROL.detail,
  });
  const result = options.head({ match: loaded, params, loaderData });
  expect(robots(result)).toBe("index, follow");
  expect(JSON.stringify(result.meta)).toContain('"@type":"TVEpisode"');
});

test("thin chapters and chapters of NSFW subjects are noindexed but followed", () => {
  for (const loaderData of [
    chapterData({ summary: null, date: null, duration: null }),
    chapterData({}, true),
  ]) {
    expect(options.headers({ match: loaded, params, loaderData })?.["X-Robots-Tag"]).toBe(
      "noindex, follow",
    );
    expect(robots(options.head({ match: loaded, params, loaderData }))).toBe("noindex, follow");
  }
});

test("a chapter that failed to load is not titled as missing", () => {
  const result = options.head({
    match: { ssr: false, status: "error", error: new Error("503") },
    params,
  });
  expect(result.meta).toContainEqual({ title: "章节暂时无法加载 - Bangumi X" });
  expect(robots(result)).toBe("noindex, nofollow");
});
