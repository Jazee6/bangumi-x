import { expect, test } from "bun:test";

import { CACHE_CONTROL, CLIENT_SHELL_HEADERS, NOT_FOUND_HEADERS } from "@/lib/seo";

import { createEntityRouteOptions } from "./entity-route";

type HeadResult = { meta: Array<Record<string, unknown>>; links: Array<Record<string, unknown>> };

const options = createEntityRouteOptions("character");
const params = { characterId: "201" };
const loaded = { ssr: false, status: "success" };

function character(name: string) {
  return {
    id: 201,
    name,
    chineseName: null,
    type: "角色",
    gender: null,
    birthday: null,
    bloodType: null,
    summary: "可验证的实体简介。",
    imageUrl: null,
    fetchedAt: "2026-09-13T03:00:00.000Z",
  };
}

function subjects(total: number) {
  return {
    total,
    groups:
      total > 0
        ? [
            {
              relation: "主角",
              items: [
                {
                  id: 42,
                  title: "星际牛仔",
                  type: "动画",
                  relation: "主角",
                  chapters: null,
                  imageUrl: null,
                },
              ],
            },
          ]
        : [],
  };
}

const head = (context: unknown) => options.head(context as never) as HeadResult;
const headers = (context: unknown) => options.headers(context as never);
const robots = (result: HeadResult) => result.meta.find((meta) => meta.name === "robots")?.content;

test("renders a valid entity ID on the client and an invalid one on the server", () => {
  const ssr = options.ssr;
  expect(ssr({ params: { status: "success", value: { characterId: "201" } } })).toBe(false);
  expect(ssr({ params: { status: "success", value: { characterId: "nope" } } })).toBeUndefined();
  expect(ssr({ params: { status: "success", value: { characterId: "0" } } })).toBeUndefined();
  expect(ssr({ params: { status: "error", error: new Error("bad") } })).toBeUndefined();
});

test("the server shell stays indexable without claiming a canonical URL", () => {
  const match = { ssr: false, status: "pending" };
  expect(headers({ match, params })).toEqual(CLIENT_SHELL_HEADERS);
  const result = head({ match, params });
  expect(robots(result)).toBe("index, follow");
  expect(result.links).toEqual([]);
});

test("an entity that failed to load is not titled as missing", () => {
  const result = head({ match: { ssr: false, status: "error", error: new Error("503") }, params });
  expect(result.meta).toContainEqual({ title: "角色暂时无法加载 - Bangumi X" });
  expect(robots(result)).toBe("noindex, nofollow");
});

test("a not-found error still uses the missing-page title", () => {
  const match = { ssr: false, status: "error", error: { isNotFound: true } };
  expect(head({ match, params }).meta).toContainEqual({ title: "页面不存在 - Bangumi X" });
});

test("a missing entity found on the client is noindexed", () => {
  const match = { ssr: false, status: "notFound" };
  expect(headers({ match, params })).toEqual(NOT_FOUND_HEADERS);
  expect(robots(head({ match, params }))).toBe("noindex, nofollow");
});

test("a loaded entity with subject relations is indexable whatever the tab", () => {
  const loaderData = {
    detail: character("斯派克"),
    subjects: subjects(1),
    related: { total: 0, groups: [] },
  };
  expect(headers({ match: loaded, params, loaderData })).toEqual({
    "Cache-Control": CACHE_CONTROL.detail,
  });
  const result = head({ match: loaded, params, loaderData });
  expect(robots(result)).toBe("index, follow");
  expect(JSON.stringify(result.meta)).toContain('"@type":"Person"');
});

test("a loaded thin entity is noindexed but followed", () => {
  const loaderData = {
    detail: { ...character("未命名角色"), summary: null },
    subjects: subjects(0),
  };
  expect(headers({ match: loaded, params, loaderData })).toEqual({
    "Cache-Control": CACHE_CONTROL.thin,
    "X-Robots-Tag": "noindex, follow",
  });
  expect(robots(head({ match: loaded, params, loaderData }))).toBe("noindex, follow");
});
