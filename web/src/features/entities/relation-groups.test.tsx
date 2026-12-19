import { expect, test } from "bun:test";
import { renderToString } from "react-dom/server";

import {
  limitRelationGroups,
  RELATION_ITEMS_BEFORE_HYDRATION,
  RelationGroups,
} from "./relation-groups";

const groups = [
  { relation: "导演", items: [1] },
  { relation: "原画", items: Array.from({ length: 100 }, (_, index) => index + 2) },
  { relation: "音乐", items: [500] },
];

test("limits relation groups to an item budget, keeping the heading of the cut group", () => {
  expect(limitRelationGroups(groups, 3)).toEqual([
    { relation: "导演", items: [1] },
    { relation: "原画", items: [2, 3] },
  ]);
  expect(limitRelationGroups(groups, 1000)).toEqual(groups);
});

test("server rendering stops at the pre-hydration item budget", () => {
  const html = renderToString(
    <RelationGroups
      groups={groups}
      getKey={(item) => item}
      renderItem={(item) => <span data-item={item} />}
    />,
  );
  expect(html.match(/data-item=/g)).toHaveLength(RELATION_ITEMS_BEFORE_HYDRATION);
  expect(html).not.toContain("音乐");
});
