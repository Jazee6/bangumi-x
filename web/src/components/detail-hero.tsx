import { HeaderTitle } from "@/components/app-shell";
import { DetailField } from "@/components/detail-field";
import { EntityImage, useImageFallback } from "@/components/entity-image";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "cn";

const heroGridClassName =
  "grid grid-cols-[7rem_minmax(0,1fr)] gap-x-4 gap-y-6 sm:grid-cols-[15rem_minmax(0,1fr)] sm:grid-rows-[auto_auto_1fr] sm:gap-x-6";
const heroRowClassName = "col-span-2 sm:col-span-1 sm:col-start-2";

/** 复用封面图片作为页面顶部的氛围背景，不产生额外请求。宽度铺满视口，桌面端会延伸到半透明侧栏之后。 */
function DetailBackdrop({ src }: { src: string | null }) {
  const { failed, imageProps } = useImageFallback(src);
  if (!src || failed) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 right-0 -z-10 h-96 w-screen overflow-hidden mask-b-from-20%"
    >
      <img
        src={src}
        alt=""
        decoding="async"
        className="size-full scale-125 object-cover opacity-25 blur-3xl saturate-150 dark:opacity-30"
        {...imageProps}
      />
    </div>
  );
}

export interface DetailHeroField {
  label: string;
  value: string;
  title?: string;
  ariaLabel?: string;
}

export function DetailHero({
  imageUrl,
  imageAlt,
  imageClassName,
  imageFallbackClassName,
  eyebrow,
  title,
  subtitle,
  fields,
  actions,
  children,
}: {
  imageUrl: string | null;
  imageAlt: string;
  imageClassName?: string;
  imageFallbackClassName?: string;
  eyebrow?: string;
  title: string;
  subtitle?: string | null;
  fields: DetailHeroField[];
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <>
      <DetailBackdrop key={imageUrl} src={imageUrl} />
      <article className={heroGridClassName}>
        <div
          className={cn(
            "bg-muted self-start overflow-hidden rounded-lg sm:row-span-3 sm:rounded-xl",
            imageClassName,
          )}
        >
          <EntityImage
            key={imageUrl}
            src={imageUrl}
            alt={imageAlt}
            fallbackClassName={imageFallbackClassName}
            iconClassName="size-10"
            priority
          />
        </div>

        <header className="min-w-0">
          {eyebrow && <p className="text-foreground/70 mb-1 text-sm">{eyebrow}</p>}
          <HeaderTitle className="text-xl font-semibold tracking-tight text-balance sm:text-3xl md:text-4xl">
            {title}
          </HeaderTitle>
          {subtitle && (
            <p className="text-foreground/70 mt-1 text-sm sm:mt-2 sm:text-base">{subtitle}</p>
          )}
          {fields.length > 0 && (
            <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-2 text-xs sm:mt-6 sm:gap-x-6 sm:gap-y-3 sm:text-sm">
              {fields.map((field) => (
                <DetailField key={field.label} {...field} />
              ))}
            </dl>
          )}
        </header>

        <div className={cn(heroRowClassName, "flex flex-wrap items-start gap-2")}>{actions}</div>

        <div className={cn(heroRowClassName, "flex min-w-0 flex-col gap-6")}>{children}</div>
      </article>
    </>
  );
}

export function DetailHeroSkeleton({ aspectClassName }: { aspectClassName: string }) {
  return (
    <div className={heroGridClassName}>
      <Skeleton shape="media" className={cn("w-full self-start sm:row-span-3", aspectClassName)} />
      <div className="min-w-0">
        <Skeleton shape="text" className="h-7 w-3/4 sm:h-10" />
        <Skeleton shape="text" className="mt-2 h-5 w-1/2 sm:h-6" />
        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 sm:mt-6 sm:gap-x-6 sm:gap-y-3">
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index}>
              <Skeleton shape="text" className="h-4 w-8 sm:h-5" />
              <Skeleton shape="text" className="mt-1 h-4 w-14 sm:h-5" />
            </div>
          ))}
        </div>
      </div>
      <div className={cn(heroRowClassName, "flex flex-wrap gap-2")}>
        <Skeleton shape="control" className="h-9 w-24" />
        <Skeleton shape="control" className="h-9 w-28" />
      </div>
      <Skeleton shape="media" className={cn(heroRowClassName, "h-28 w-full")} />
    </div>
  );
}
