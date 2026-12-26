import { Link } from "@tanstack/react-router";

import type { CharacterType, PersonType } from "share";

import { EntityImage } from "@/components/entity-image";
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item";

export const entityDetails = (...parts: Array<string | null | false | undefined>) =>
  parts.filter(Boolean).join(" · ");

/** 「角色」与「个人」是默认类型，在卡片中重复显示没有信息量。 */
export const entityTypeLabel = (type: CharacterType | PersonType) =>
  type === "角色" || type === "个人" ? null : type;

interface EntityCardProps {
  imageUrl: string | null;
  title: string;
  description: string;
  link: React.ReactElement<typeof Link>;
  singleLineDescription?: boolean;
}

export function EntityCard({
  imageUrl,
  title,
  description,
  link,
  singleLineDescription = false,
}: EntityCardProps) {
  return (
    <Item variant="outline" alignment="start" render={link}>
      <ItemMedia variant="avatar">
        <EntityImage
          key={imageUrl}
          src={imageUrl}
          alt={`${title}图片`}
          className="object-top"
          iconClassName="size-5"
        />
      </ItemMedia>
      <ItemContent>
        <ItemTitle>{title}</ItemTitle>
        {description && (
          <ItemDescription variant={singleLineDescription ? "single-line" : "default"}>
            {description}
          </ItemDescription>
        )}
      </ItemContent>
    </Item>
  );
}
