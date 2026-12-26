import { Link } from "@tanstack/react-router";

import type { ChapterDetail } from "share";

import { HeaderTitle } from "@/components/app-shell";
import { CrawlNavigation } from "@/components/crawl-navigation";
import { DetailField } from "@/components/detail-field";
import { DetailShareButton } from "@/components/detail-share-button";
import { SummaryEmpty } from "@/components/empty-states";
import { EntityCard } from "@/features/entities/entity-cards";

export function ChapterView({ chapter }: { chapter: ChapterDetail }) {
  return (
    <div className="mx-auto w-full max-w-4xl p-4 sm:p-6">
      <article>
        <div className="text-muted-foreground flex items-center gap-2 text-sm">
          <span>{chapter.type}</span>
          {chapter.sequence !== null && <span>#{chapter.sequence}</span>}
        </div>
        <HeaderTitle className="mt-2 text-2xl font-semibold tracking-tight text-balance sm:text-3xl md:text-4xl">
          {chapter.title}
        </HeaderTitle>

        {(chapter.date || chapter.duration) && (
          <dl className="mt-6 flex flex-wrap gap-x-6 gap-y-3 text-sm">
            {chapter.date && <DetailField label="日期" value={chapter.date} />}
            {chapter.duration && <DetailField label="时长" value={chapter.duration} />}
          </dl>
        )}

        <div className="mt-6 max-w-md">
          <EntityCard
            imageUrl={chapter.subject.imageUrl}
            title={chapter.subject.title}
            description={chapter.subject.type}
            link={
              <Link
                to="/subjects/$subjectId"
                params={{ subjectId: chapter.subject.id.toString() }}
              />
            }
          />
        </div>

        <div className="mt-6 flex flex-wrap gap-2">
          <DetailShareButton title={chapter.title} />
        </div>

        <section className="text-muted-foreground mt-6 leading-7">
          {chapter.summary ? (
            <p className="whitespace-pre-line">{chapter.summary}</p>
          ) : (
            <SummaryEmpty />
          )}
        </section>

        <CrawlNavigation aria-label="章节导航" className="mt-8 border-t pt-4 text-sm">
          <Link
            to="/subjects/$subjectId"
            params={{ subjectId: chapter.subject.id.toString() }}
            className="text-muted-foreground hover:text-foreground underline underline-offset-4 transition-colors"
          >
            返回全部章节
          </Link>
        </CrawlNavigation>
      </article>
    </div>
  );
}
