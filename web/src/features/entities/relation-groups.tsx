import { Fragment, useSyncExternalStore } from "react";

import type { RelationGroup } from "share";

const defaultGridClass = "grid gap-3 md:grid-cols-2 xl:grid-cols-3";

/**
 * Staff and work lists can reach hundreds of cards, and rendering them all during SSR exceeds the
 * Workers CPU budget. SSR and the hydration pass render this many items; the rest mount right after
 * hydration from the same query data, while JSON-LD still lists every item for crawlers. Client-side
 * navigations render the full list at once, so scroll restoration is never clamped.
 */
export const RELATION_ITEMS_BEFORE_HYDRATION = 60;

export function limitRelationGroups<T>(
  groups: RelationGroup<T>[],
  budget: number,
): RelationGroup<T>[] {
  const limited: RelationGroup<T>[] = [];
  let remaining = budget;
  for (const group of groups) {
    if (remaining <= 0) break;
    limited.push(
      group.items.length <= remaining
        ? group
        : { ...group, items: group.items.slice(0, remaining) },
    );
    remaining -= group.items.length;
  }
  return limited;
}

const subscribeNever = () => () => {};
const isClient = () => true;
const isServer = () => false;

export function RelationGroups<T>({
  groups,
  getKey,
  renderItem,
  gridClassName,
}: {
  groups: RelationGroup<T>[];
  getKey: (item: T) => React.Key;
  renderItem: (item: T) => React.ReactNode;
  gridClassName?: string;
}) {
  const isClientRender = useSyncExternalStore(subscribeNever, isClient, isServer);
  const visibleGroups = isClientRender
    ? groups
    : limitRelationGroups(groups, RELATION_ITEMS_BEFORE_HYDRATION);

  return (
    <div className="space-y-8">
      {visibleGroups.map((group) => (
        <section key={group.relation}>
          <h3 className="mb-3 text-base font-semibold">{group.relation}</h3>
          <div className={gridClassName ?? defaultGridClass}>
            {group.items.map((item) => (
              <Fragment key={getKey(item)}>{renderItem(item)}</Fragment>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
