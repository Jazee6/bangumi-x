import { DetailHero } from "@/components/detail-hero";
import { DetailShareButton } from "@/components/detail-share-button";
import { SummaryEmpty } from "@/components/empty-states";
import { CollapsibleSummary } from "@/features/subjects/collapsible-summary";

interface EntityDetailProps {
  name: string;
  imageUrl: string | null;
  type: string;
  fields: Array<{ label: string; value: string | null }>;
  summary: string | null;
  children?: React.ReactNode;
}

export function EntityDetail({
  name,
  imageUrl,
  type,
  fields,
  summary,
  children,
}: EntityDetailProps) {
  const visibleFields = fields.filter(
    (field): field is { label: string; value: string } => field.value !== null,
  );

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-6">
      <DetailHero
        imageUrl={imageUrl}
        imageAlt={`${name}图片`}
        imageFallbackClassName="aspect-[3/4]"
        eyebrow={type}
        title={name}
        fields={visibleFields}
        actions={<DetailShareButton title={name} />}
      >
        <section className="text-foreground/70 leading-7">
          {summary ? <CollapsibleSummary text={summary} /> : <SummaryEmpty />}
        </section>
      </DetailHero>
      {children}
    </div>
  );
}
