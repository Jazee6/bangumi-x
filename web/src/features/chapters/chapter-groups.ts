import type { ChapterSummary, ChapterType } from "share";

export interface ChapterGroup {
  type: ChapterType;
  chapters: ChapterSummary[];
}

/** 把相邻的同类章节归为一组；保持上游顺序，继续加载时不会在已显示的内容之前插入章节。 */
export function groupChapters(chapters: readonly ChapterSummary[]): ChapterGroup[] {
  const groups: ChapterGroup[] = [];
  for (const chapter of chapters) {
    const last = groups.at(-1);
    if (last?.type === chapter.type) last.chapters.push(chapter);
    else groups.push({ type: chapter.type, chapters: [chapter] });
  }
  return groups;
}
