import { Link } from "@tanstack/react-router";
import { ListVideo } from "lucide-react";

import type { ChapterSummary } from "share";

import { ChapterListSkeleton } from "@/components/content-skeletons";
import { ErrorEmpty } from "@/components/error-empty";
import { InfiniteScrollFooter } from "@/components/infinite-scroll-footer";
import { Badge } from "@/components/ui/badge";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { groupChapters } from "@/features/chapters/chapter-groups";
import type { ChapterListQuery } from "@/features/chapters/chapter-query";

export function ChapterList({
  query,
  nextBroadcastDate,
}: {
  query: ChapterListQuery;
  /** 下一放送话的放送日；没有时不标记。 */
  nextBroadcastDate?: string;
}) {
  const chapters = query.data?.pages.flatMap((page) => page.data);

  return (
    <>
      {query.isPending && <ChapterListLoading />}
      {query.isError && !query.data && (
        <ChapterListError
          message={query.error.message}
          retrying={query.isFetching}
          onRetry={() => void query.refetch()}
        />
      )}
      {chapters?.length === 0 && <ChapterListEmpty />}
      {chapters && chapters.length > 0 && (
        <div className="flex flex-col gap-8">
          {groupChapters(chapters).map((group) => (
            <section key={group.chapters[0]?.id}>
              <h3 className="mb-3 text-base font-semibold">{group.type}</h3>
              <ol className="divide-y overflow-hidden rounded-2xl border">
                {group.chapters.map((chapter) => (
                  <li key={chapter.id}>
                    <ChapterRow
                      chapter={chapter}
                      next={chapter.type === "本篇" && chapter.date === nextBroadcastDate}
                    />
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </div>
      )}

      <InfiniteScrollFooter state={query} loadingLabel="正在加载更多章节" />
    </>
  );
}

function ChapterRow({ chapter, next }: { chapter: ChapterSummary; next: boolean }) {
  return (
    <Link
      to="/chapters/$chapterId"
      params={{ chapterId: chapter.id.toString() }}
      className="hover:bg-muted focus-visible:ring-ring/50 flex items-center gap-3 px-4 py-2.5 text-sm transition-colors outline-none focus-visible:ring-3 focus-visible:ring-inset"
    >
      {chapter.sequence !== null && (
        <span className="text-muted-foreground min-w-6 shrink-0 tabular-nums">
          {chapter.sequence}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
        <span className="line-clamp-2 min-w-0 font-medium">{chapter.title}</span>
        {next && <Badge>下一放送话</Badge>}
      </span>
      {chapter.duration && (
        <span className="text-muted-foreground hidden shrink-0 text-xs tabular-nums sm:inline">
          {chapter.duration}
        </span>
      )}
      {chapter.date && (
        <span className="text-muted-foreground shrink-0 text-xs tabular-nums">{chapter.date}</span>
      )}
    </Link>
  );
}

function ChapterListLoading() {
  return <ChapterListSkeleton />;
}

function ChapterListError({
  message,
  retrying,
  onRetry,
}: {
  message: string;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <ErrorEmpty
      title="章节加载失败"
      message={message}
      retrying={retrying}
      onRetry={onRetry}
      className="mt-0 min-h-48"
    />
  );
}

function ChapterListEmpty() {
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ListVideo />
        </EmptyMedia>
        <EmptyTitle>暂无章节</EmptyTitle>
        <EmptyDescription>这个条目还没有可浏览的章节。</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
