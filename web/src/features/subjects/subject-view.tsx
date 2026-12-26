import { ExternalLink } from "lucide-react";

import type { SubjectDetail } from "share";

import { DetailHero, type DetailHeroField } from "@/components/detail-hero";
import { DetailShareButton } from "@/components/detail-share-button";
import { SummaryEmpty } from "@/components/empty-states";
import { IconTooltipButton } from "@/components/icon-tooltip-button";
import { CollapsibleSummary } from "@/features/subjects/collapsible-summary";
import { getBroadcastDisplay } from "share";
import { useLocalDate } from "@/features/broadcast/use-local-date";
import { SubjectCollectionControl } from "@/features/collections/subject-collection-control";
import { SubjectDetailProgressControl } from "@/features/progress/subject-progress-control";
import { Badge } from "@/components/ui/badge";

export function SubjectView({
  subject,
  children,
  openCollection = false,
  onCollectionIntentConsumed,
}: {
  subject: SubjectDetail;
  children?: React.ReactNode;
  openCollection?: boolean;
  onCollectionIntentConsumed?: () => void;
}) {
  const today = useLocalDate();
  const broadcast = getBroadcastDisplay(subject.broadcast, today);

  const fields = [
    subject.score !== null && { label: "评分", value: subject.score.toFixed(1) },
    subject.rank !== null && { label: "排名", value: `#${subject.rank}` },
    broadcast && {
      label: "放送",
      value: broadcast.detailText,
      title: broadcast.date,
      ariaLabel: `${broadcast.detailText}，日期 ${broadcast.date}`,
    },
    subject.date && { label: "日期", value: subject.date },
    subject.platform && { label: "平台", value: subject.platform },
  ].filter((field) => Boolean(field)) as DetailHeroField[];

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      <DetailHero
        imageUrl={subject.imageUrl}
        imageAlt={`${subject.title}封面`}
        imageClassName="aspect-[2/3]"
        title={subject.title}
        subtitle={subject.originalTitle}
        fields={fields}
        actions={
          <>
            <SubjectCollectionControl
              subjectId={subject.id}
              openAfterLogin={openCollection}
              onIntentConsumed={onCollectionIntentConsumed}
            />
            <SubjectDetailProgressControl
              subjectId={subject.id}
              title={subject.title}
              type={subject.type}
              totalChapters={subject.totalChapters}
            />
            <DetailShareButton title={subject.title} />
            {subject.type === "动画" && (
              <IconTooltipButton
                label="前往 Mikan"
                nativeButton={false}
                render={
                  <a
                    href={`https://mikanani.kas.pub/Home/Search?searchstr=${encodeURIComponent(subject.title)}`}
                    target="_blank"
                    rel="noreferrer noopener"
                  />
                }
              >
                <ExternalLink />
              </IconTooltipButton>
            )}
          </>
        }
      >
        <section className="text-foreground/70 leading-7">
          {subject.summary ? <CollapsibleSummary text={subject.summary} /> : <SummaryEmpty />}
        </section>

        {(subject.nsfw || subject.tags.length > 0) && (
          <ul aria-label="标签" className="flex flex-wrap gap-2">
            {subject.nsfw && (
              <li>
                <Badge variant="destructive">NSFW</Badge>
              </li>
            )}
            {subject.tags.map((tag) => (
              <li key={tag}>
                <Badge variant="secondary">{tag}</Badge>
              </li>
            ))}
          </ul>
        )}
      </DetailHero>
      {children}
    </div>
  );
}
