import { useInfiniteQuery, useQuery, useSuspenseQuery } from "@tanstack/react-query";
import {
  createFileRoute,
  Link,
  notFound,
  Outlet,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import type { SourceMetadata } from "share";

import { routeTabClassName, RouteTabs } from "@/components/route-tabs";
import { subjectCharactersQueryOptions } from "@/features/characters/character-query";
import { chapterListQueryOptions } from "@/features/chapters/chapter-query";
import { subjectPersonsQueryOptions } from "@/features/persons/person-query";
import { subjectQueryOptions } from "@/features/subjects/subject-query";
import { SubjectError, SubjectLoading } from "@/features/subjects/subject-states";
import { SubjectView } from "@/features/subjects/subject-view";
import { ApiRequestError } from "@/lib/api-error";
import {
  buildClientShellHead,
  buildMissingDataHead,
  CACHE_CONTROL,
  CLIENT_SHELL_HEADERS,
  clientRenderedDetail,
  isClientRenderedShell,
  NOT_FOUND_HEADERS,
} from "@/lib/seo";

const SHELL_TITLES = { characters: "角色列表", persons: "制作与演出人员" };

function getActiveTab(pathname: string) {
  return (/^\/subjects\/[^/]+\/(characters|persons)(?:\/|$)/.exec(pathname)?.[1] ?? "chapters") as
    "chapters" | "characters" | "persons";
}

export const Route = createFileRoute("/_app/subjects/$subjectId")({
  // 角色与人物子页只在客户端渲染，子路由继承这里的取值；条目详情继续 SSR（ADR 0021）。
  ssr: ({ location, params }) =>
    getActiveTab(location.pathname) === "chapters"
      ? undefined
      : clientRenderedDetail("subjectId")({ params }),
  validateSearch: (search: Record<string, unknown>) =>
    search.collect === true || search.collect === "true" ? { collect: true as const } : {},
  beforeLoad: ({ params }) => {
    const id = Number(params.subjectId);
    if (!Number.isInteger(id) || id <= 0) {
      throw notFound({ headers: NOT_FOUND_HEADERS });
    }
  },
  loader: async ({ context, params }) => {
    try {
      const subject = await context.queryClient.query({
        ...subjectQueryOptions(params.subjectId),
        staleTime: "static",
      });
      const source: SourceMetadata | undefined = subject.fetchedAt
        ? { url: `https://bgm.tv/subject/${subject.id}`, fetchedAt: subject.fetchedAt }
        : undefined;
      return { subject, source };
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) {
        throw notFound({ headers: NOT_FOUND_HEADERS });
      }
      throw error;
    }
  },
  headers: ({ loaderData, match }) =>
    isClientRenderedShell(match, loaderData)
      ? CLIENT_SHELL_HEADERS
      : { "Cache-Control": CACHE_CONTROL.detail },
  // 服务端只执行到首个不走 SSR 的路由，外壳的 head 因此由父路由输出；加载后以子路由的为准。
  head: ({ loaderData, match, matches }) => {
    const tab = getActiveTab(matches.at(-1)?.pathname ?? "");
    if (loaderData || tab === "chapters") return {};
    return isClientRenderedShell(match, loaderData)
      ? buildClientShellHead(SHELL_TITLES[tab])
      : buildMissingDataHead(match, "invalid-subject", SHELL_TITLES[tab]);
  },
  pendingComponent: SubjectRouteLoading,
  errorComponent: SubjectRouteError,
  component: SubjectLayout,
});

function useActiveTab() {
  return getActiveTab(useRouterState({ select: (state) => state.location.pathname }));
}

function SubjectRouteLoading() {
  return <SubjectLoading tab={useActiveTab()} />;
}

function SubjectLayout() {
  const { subjectId } = Route.useParams();
  const { data: subject } = useSuspenseQuery(subjectQueryOptions(subjectId));
  const chapterQuery = useInfiniteQuery({
    ...chapterListQueryOptions(subjectId),
    enabled: false,
  });
  const characterQuery = useQuery({
    ...subjectCharactersQueryOptions(subjectId),
    enabled: false,
  });
  const personQuery = useQuery({
    ...subjectPersonsQueryOptions(subjectId),
    enabled: false,
  });
  const chapterCount = chapterQuery.data?.pages[0]?.total ?? subject.totalChapters;
  const { collect } = Route.useSearch();
  const navigate = Route.useNavigate();
  const activeTab = useActiveTab();

  return (
    <SubjectView
      subject={subject}
      openCollection={collect}
      onCollectionIntentConsumed={() =>
        void navigate({
          search: (previous) => ({ ...previous, collect: undefined }),
          replace: true,
          resetScroll: false,
        })
      }
    >
      <RouteTabs aria-label="条目关联导航" className="mt-6">
        <Link
          to="/subjects/$subjectId"
          params={{ subjectId }}
          activeOptions={{ exact: true }}
          resetScroll={false}
          aria-current={activeTab === "chapters" ? "page" : undefined}
          className={routeTabClassName}
        >
          章节
          {chapterCount !== null && (
            <span className="text-muted-foreground tabular-nums">{chapterCount}</span>
          )}
        </Link>
        <Link
          to="/subjects/$subjectId/characters"
          params={{ subjectId }}
          resetScroll={false}
          aria-current={activeTab === "characters" ? "page" : undefined}
          className={routeTabClassName}
        >
          角色
          {characterQuery.data && (
            <span className="text-muted-foreground tabular-nums">{characterQuery.data.total}</span>
          )}
        </Link>
        <Link
          to="/subjects/$subjectId/persons"
          params={{ subjectId }}
          resetScroll={false}
          aria-current={activeTab === "persons" ? "page" : undefined}
          className={routeTabClassName}
        >
          人物
          {personQuery.data && (
            <span className="text-muted-foreground tabular-nums">{personQuery.data.total}</span>
          )}
        </Link>
      </RouteTabs>

      <div className="mt-4">
        <Outlet />
      </div>
    </SubjectView>
  );
}

function SubjectRouteError({ error }: { error: unknown }) {
  const router = useRouter();
  const routeError = error instanceof Error ? error : new Error("条目暂时无法加载。");
  const retryable = !(routeError instanceof ApiRequestError && routeError.status < 500);

  return (
    <SubjectError error={routeError} retryable={retryable} onRetry={() => router.invalidate()} />
  );
}
