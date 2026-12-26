import { describe, expect, test } from "bun:test";

import { CACHE_CONTROL, CLIENT_SHELL_HEADERS } from "@/lib/seo";

import { Route as SubjectRoute } from "./$subjectId";
import { Route as CharactersRoute } from "./$subjectId/characters";
import { Route as PersonsRoute } from "./$subjectId/persons";

type HeadResult = {
  meta?: Array<Record<string, unknown>>;
  links?: Array<Record<string, unknown>>;
};
type Options = {
  ssr: (context: unknown) => unknown;
  head: (context: unknown) => HeadResult;
  headers: (context: unknown) => Record<string, string>;
};

const subjectOptions = SubjectRoute.options as unknown as Options;
const params = { subjectId: "42" };
const shell = { ssr: false, status: "pending" };
const loaded = { ssr: false, status: "success" };
const robots = (result: HeadResult) => result.meta?.find((meta) => meta.name === "robots")?.content;

function subject(nsfw = false) {
  return { id: 42, title: "星际牛仔", type: "动画", nsfw, imageUrl: null };
}

const characters = {
  total: 1,
  groups: [
    {
      relation: "主角",
      items: [{ id: 201, name: "斯派克", type: "角色", imageUrl: null, actors: [] }],
    },
  ],
};
const persons = {
  total: 1,
  groups: [
    {
      relation: "导演",
      items: [
        { id: 302, name: "渡边信一郎", type: "个人", careers: [], chapters: null, imageUrl: null },
      ],
    },
  ],
};

test("only the relation subpages skip SSR, and only for valid IDs (ADR 0021)", () => {
  const ssr = (subjectId: string, suffix = "") =>
    subjectOptions.ssr({
      location: { pathname: `/subjects/${subjectId}${suffix}` },
      params: { status: "success", value: { subjectId } },
    });
  expect(ssr("42")).toBeUndefined();
  expect(ssr("42", "/characters")).toBe(false);
  expect(ssr("42", "/persons")).toBe(false);
  expect(ssr("nope", "/characters")).toBeUndefined();
});

describe.each([
  ["characters", CharactersRoute.options, { characters }, "角色列表", "斯派克"],
  ["persons", PersonsRoute.options, { persons }, "制作与演出人员", "渡边信一郎"],
] as const)("/subjects/:id/%s", (tab, routeOptions, relations, label, name) => {
  const options = routeOptions as unknown as Options;
  const matches = [{ pathname: `/subjects/42/${tab}` }];

  test("the shared shell is indexable without claiming a canonical URL", () => {
    expect(subjectOptions.headers({ match: shell, matches, params })).toEqual(CLIENT_SHELL_HEADERS);
    const result = subjectOptions.head({ match: shell, matches, params });
    expect(result.meta).toContainEqual({ title: `${label} - Bangumi X` });
    expect(robots(result)).toBe("index, follow");
    expect(JSON.stringify(result)).not.toContain("canonical");
  });

  test("a load failure is noindexed without being titled as missing", () => {
    const match = { ssr: false, status: "error", error: new Error("503") };
    const result = subjectOptions.head({ match, matches, params });
    expect(result.meta).toContainEqual({ title: `${label}暂时无法加载 - Bangumi X` });
    expect(robots(result)).toBe("noindex, nofollow");
  });

  test("loaded data adds the canonical URL and JSON-LD", () => {
    const loaderData = { subject: subject(), ...relations };
    expect(options.headers({ loaderData, match: loaded, params })).toEqual({
      "Cache-Control": CACHE_CONTROL.detail,
    });
    const result = options.head({ loaderData, match: loaded, params });
    expect(robots(result)).toBe("index, follow");
    expect(result.links).toContainEqual({
      rel: "canonical",
      href: `https://bgmx.jaze.top/subjects/42/${tab}`,
    });
    const json = JSON.stringify(result);
    for (const text of ["BreadcrumbList", `https://bgm.tv/subject/42/${tab}`, name]) {
      expect(json).toContain(text);
    }
  });

  test("NSFW subjects are noindexed but followed", () => {
    const loaderData = { subject: subject(true), ...relations };
    expect(options.headers({ loaderData, match: loaded, params })["X-Robots-Tag"]).toBe(
      "noindex, follow",
    );
    expect(robots(options.head({ loaderData, match: loaded, params }))).toBe("noindex, follow");
  });
});
