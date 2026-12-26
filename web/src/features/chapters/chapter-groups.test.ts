import { expect, test } from "bun:test";

import type { ChapterSummary, ChapterType } from "share";

import { groupChapters } from "./chapter-groups";

const chapter = (id: number, type: ChapterType): ChapterSummary => ({
  id,
  type,
  sequence: id,
  title: `章节 ${id}`,
  date: null,
  duration: null,
});

test("groups adjacent chapters of the same type without reordering them", () => {
  const groups = groupChapters([
    chapter(1, "本篇"),
    chapter(2, "本篇"),
    chapter(3, "OP"),
    chapter(4, "本篇"),
  ]);

  expect(groups.map((group) => [group.type, group.chapters.map(({ id }) => id)])).toEqual([
    ["本篇", [1, 2]],
    ["OP", [3]],
    ["本篇", [4]],
  ]);
  expect(groupChapters([])).toEqual([]);
});
