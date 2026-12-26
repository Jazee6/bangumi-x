import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { FileQuestion } from "lucide-react";

import { RelationCollectionSkeleton } from "@/components/content-skeletons";
import { DetailHeroSkeleton } from "@/components/detail-hero";
import { ErrorEmpty } from "@/components/error-empty";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiRequestError } from "@/lib/api-error";

export function EntityLoading({
  tab = "subjects",
}: {
  tab?: "subjects" | "persons" | "characters";
}) {
  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6" aria-busy="true">
      <DetailHeroSkeleton aspectClassName="aspect-[3/4]" />
      <div className="mt-6">
        <Skeleton shape="pill" className="h-9 w-64" />
        <div className="mt-4">
          <RelationCollectionSkeleton variant={tab === "subjects" ? "poster" : "entity"} />
        </div>
      </div>
    </div>
  );
}

export function EntityRouteError({
  kind,
  error,
  onRetry,
}: {
  kind: "角色" | "人物";
  error: Error;
  onRetry: () => Promise<void>;
}) {
  const [retrying, setRetrying] = useState(false);
  const retryable = !(error instanceof ApiRequestError && error.status < 500);

  const retry = async () => {
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      {retryable ? (
        <ErrorEmpty
          title={`${kind}加载失败`}
          message={error.message}
          retrying={retrying}
          onRetry={() => void retry()}
        />
      ) : (
        <Empty variant="outline" className="min-h-72">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <FileQuestion />
            </EmptyMedia>
            <EmptyTitle>无法查看此{kind}</EmptyTitle>
            <EmptyDescription>{error.message}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button nativeButton={false} render={<Link to="/" />}>
              返回首页
            </Button>
          </EmptyContent>
        </Empty>
      )}
    </div>
  );
}
