import { cn } from "cn";

/** 所有封面网格共用同一套列数与间距，包括骨架屏。 */
export const posterGridClassName =
  "grid grid-cols-3 gap-x-3 gap-y-4 sm:gap-x-4 sm:gap-y-6 md:grid-cols-4 xl:grid-cols-6 2xl:grid-cols-8";

export function PosterGrid({ className, ...props }: React.ComponentPropsWithoutRef<"div">) {
  return <div className={cn(posterGridClassName, className)} {...props} />;
}
