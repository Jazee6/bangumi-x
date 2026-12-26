import { Link } from "@tanstack/react-router";

import { EntityImage } from "@/components/entity-image";
import { Badge } from "@/components/ui/badge";

interface SubjectPosterCardProps {
  id: number;
  title: string;
  imageUrl: string | null;
  score?: number | null;
  /** 榜内名次，仅在排行榜中显示。 */
  position?: number;
}

export function SubjectPosterCard({
  id,
  title,
  imageUrl,
  score,
  position,
}: SubjectPosterCardProps) {
  return (
    <article className="min-w-0">
      <Link
        to="/subjects/$subjectId"
        params={{ subjectId: id.toString() }}
        aria-label={`查看条目：${title}`}
        className="focus-visible:ring-ring block rounded-lg outline-none focus-visible:ring-3"
      >
        <div className="bg-muted relative aspect-[2/3] overflow-hidden rounded-lg">
          <EntityImage src={imageUrl} alt={`${title}封面`} />
          {score != null && (
            <Badge variant="poster" className="absolute top-1.5 right-1.5 sm:top-2 sm:right-2">
              {score.toFixed(1)}
            </Badge>
          )}
          {position !== undefined && (
            <Badge variant="poster" className="absolute bottom-1.5 left-1.5 sm:bottom-2 sm:left-2">
              {position}
            </Badge>
          )}
        </div>
      </Link>
      <h2 className="mt-1.5 line-clamp-2 text-xs font-medium wrap-break-word sm:mt-2 sm:text-sm">
        <Link
          to="/subjects/$subjectId"
          params={{ subjectId: id.toString() }}
          className="hover:underline focus-visible:underline focus-visible:outline-none"
        >
          {title}
        </Link>
      </h2>
    </article>
  );
}
