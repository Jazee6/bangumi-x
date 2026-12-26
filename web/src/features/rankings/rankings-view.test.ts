import { expect, test } from "bun:test";

import type { RankingsPage } from "share";

import { getRankedSubjects } from "./rankings-view";

const page = (number: number, ids: number[]): RankingsPage => ({
  page: number,
  pageSize: 2,
  data: ids.map((id) => ({
    id,
    title: `条目 ${id}`,
    type: "动画",
    imageUrl: null,
    score: null,
    rank: id * 100,
    nsfw: false,
  })),
  hasPrevious: number > 1,
  hasNext: true,
});

const positions = (pages: RankingsPage[]) =>
  getRankedSubjects(pages).map(({ id, position }) => [id, position]);

test("ranks subjects continuously across pages", () => {
  expect(positions([page(1, [7, 8]), page(2, [9])])).toEqual([
    [7, 1],
    [8, 2],
    [9, 3],
  ]);
});

test("keeps the position when a visit starts from a later page", () => {
  expect(positions([page(3, [11, 12])])).toEqual([
    [11, 5],
    [12, 6],
  ]);
});
