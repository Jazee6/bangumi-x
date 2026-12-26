import { Link } from "@tanstack/react-router";
import { Trophy } from "lucide-react";

import {
  getCurrentYear,
  isFutureSeason,
  RANKINGS_MIN_YEAR,
  type RankingsPage,
  type Season,
} from "share";

import {
  InfiniteScrollFooter,
  type InfiniteScrollState,
} from "@/components/infinite-scroll-footer";
import { CrawlNavigation } from "@/components/crawl-navigation";
import { routeTabClassName, RouteTabs } from "@/components/route-tabs";
import { PosterGrid } from "@/components/poster-grid";
import { SubjectPosterCard } from "@/components/subject-poster-card";
import { TabsScroller } from "@/components/tabs-scroller";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { getRankingYears } from "@/features/rankings/rankings-search";

const SEASONS: Array<{ value: Season; label: string; month: number }> = [
  { value: "winter", label: "冬季", month: 1 },
  { value: "spring", label: "春季", month: 4 },
  { value: "summer", label: "夏季", month: 7 },
  { value: "autumn", label: "秋季", month: 10 },
];

function SeasonLabel({ label, month }: { label: string; month: number }) {
  return (
    <span>
      {label}
      <span className="hidden sm:inline">（{month}月）</span>
    </span>
  );
}

export function RankingsControls({
  year,
  season,
  onYearChange,
}: {
  year: number;
  season: Season;
  onYearChange?: (year: number) => void;
}) {
  const currentYear = getCurrentYear();
  const yearItems = getRankingYears(currentYear).map((option) => ({
    value: option.toString(),
    label: `${option} 年`,
  }));

  return (
    <div className="mt-4 flex items-center justify-between gap-3">
      <TabsScroller activeKey={season}>
        <RouteTabs aria-label="季度导航">
          {SEASONS.map(({ value, label, month }) =>
            isFutureSeason(year, value) ? (
              <span
                key={value}
                aria-disabled="true"
                className={`${routeTabClassName} cursor-not-allowed opacity-50`}
              >
                <SeasonLabel label={label} month={month} />
              </span>
            ) : (
              <Link
                key={value}
                to="/rankings/$year/$season"
                params={{ year: year.toString(), season: value }}
                resetScroll={false}
                aria-current={value === season ? "page" : undefined}
                className={routeTabClassName}
              >
                <SeasonLabel label={label} month={month} />
              </Link>
            ),
          )}
        </RouteTabs>
      </TabsScroller>
      <Select
        items={yearItems}
        value={year.toString()}
        onValueChange={(value) => onYearChange?.(Number(value))}
      >
        <SelectTrigger aria-label="年份" className="shrink-0">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">
          {yearItems.map(({ value, label }) => (
            <SelectItem key={value} value={value}>
              {label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <CrawlNavigation aria-label="年份导航" className="flex gap-4 text-sm">
        {year > RANKINGS_MIN_YEAR && (
          <Link
            to="/rankings/$year/$season"
            params={{ year: (year - 1).toString(), season }}
            resetScroll={false}
          >
            {year - 1} 年
          </Link>
        )}
        {year < currentYear && !isFutureSeason(year + 1, season) && (
          <Link
            to="/rankings/$year/$season"
            params={{ year: (year + 1).toString(), season }}
            resetScroll={false}
          >
            {year + 1} 年
          </Link>
        )}
      </CrawlNavigation>
    </div>
  );
}

/** 榜内名次从 1 连续计数；从中间页进入时按该页的起始位置计算。 */
export function getRankedSubjects(pages: RankingsPage[]) {
  return pages.flatMap(({ page, pageSize, data }) =>
    data.map((subject, index) => ({ ...subject, position: (page - 1) * pageSize + index + 1 })),
  );
}

export function RankingsCollection({
  pages,
  state,
}: {
  pages: RankingsPage[];
  state: InfiniteScrollState;
}) {
  const subjects = getRankedSubjects(pages);
  if (subjects.length === 0) {
    return (
      <Empty variant="outline" className="mt-6 min-h-72">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Trophy />
          </EmptyMedia>
          <EmptyTitle>暂无排行榜条目</EmptyTitle>
          <EmptyDescription>可以切换其他年份或季度继续浏览。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <div className="mt-4">
      <PosterGrid>
        {subjects.map((subject) => (
          <SubjectPosterCard
            key={subject.id}
            id={subject.id}
            title={subject.title}
            imageUrl={subject.imageUrl}
            score={subject.score}
            position={subject.position}
          />
        ))}
      </PosterGrid>
      <InfiniteScrollFooter state={state} />
    </div>
  );
}
