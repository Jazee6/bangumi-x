import type { MiniContentPolicy } from "share";

import { publicPageCache } from "./memory-cache";
import { requestJson } from "./request";

// 名单由 Server 下发，调整后无需发版；本地持久化 1 小时，取不到时沿用上次成功取到的名单。
const STORAGE_KEY = "contentPolicy";
const STALE_TIME = 60 * 60 * 1_000;

interface StoredContentPolicy {
  blockedSubjectIds: number[];
  expiresAt?: number;
}

export interface ContentPolicy {
  /** 详情页按 NSFW 处理：显示内容不可访问。 */
  isBlockedSubject(subject: { id: number; nsfw: boolean }): boolean;
  /** 列表中直接移除。 */
  withoutBlockedSubjects<T extends { id: number }>(subjects: T[]): T[];
  /** 移除后变空的分组一并移除。 */
  withoutBlockedGroups<T extends { id: number }, G extends { items: T[] }>(groups: G[]): G[];
}

export function createContentPolicy(blockedSubjectIds: Iterable<number>): ContentPolicy {
  const blocked = new Set(blockedSubjectIds);
  const withoutBlockedSubjects = <T extends { id: number }>(subjects: T[]) =>
    subjects.filter((subject) => !blocked.has(subject.id));
  return {
    isBlockedSubject: (subject) => subject.nsfw || blocked.has(subject.id),
    withoutBlockedSubjects,
    withoutBlockedGroups: (groups) =>
      groups
        .map((group) => ({ ...group, items: withoutBlockedSubjects(group.items) }))
        .filter((group) => group.items.length > 0),
  };
}

function readStoredPolicy(): StoredContentPolicy | null {
  try {
    const value = wx.getStorageSync(STORAGE_KEY) as unknown;
    if (Array.isArray(value)) {
      return { blockedSubjectIds: value.filter((id): id is number => Number.isInteger(id)) };
    }
    if (
      value &&
      typeof value === "object" &&
      Array.isArray((value as StoredContentPolicy).blockedSubjectIds)
    ) {
      const record = value as StoredContentPolicy;
      return {
        blockedSubjectIds: record.blockedSubjectIds.filter((id): id is number =>
          Number.isInteger(id),
        ),
        expiresAt: typeof record.expiresAt === "number" ? record.expiresAt : undefined,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export async function loadContentPolicy(): Promise<ContentPolicy> {
  const now = Date.now();
  const cached = publicPageCache.get<MiniContentPolicy>(STORAGE_KEY, now);
  if (cached) return createContentPolicy(cached.blockedSubjectIds);

  const stored = readStoredPolicy();
  if (stored?.expiresAt && stored.expiresAt > now) {
    publicPageCache.set(
      STORAGE_KEY,
      { blockedSubjectIds: stored.blockedSubjectIds },
      stored.expiresAt - now,
      now,
    );
    return createContentPolicy(stored.blockedSubjectIds);
  }

  try {
    const { blockedSubjectIds } = await publicPageCache.load(STORAGE_KEY, STALE_TIME, async () => {
      const policy = await requestJson<MiniContentPolicy>("/mini/content-policy");
      try {
        wx.setStorageSync(STORAGE_KEY, {
          blockedSubjectIds: policy.blockedSubjectIds,
          expiresAt: Date.now() + STALE_TIME,
        } satisfies StoredContentPolicy);
      } catch {
        // 写入失败只影响下次离线或冷启动复用。
      }
      return policy;
    });
    return createContentPolicy(blockedSubjectIds);
  } catch {
    return createContentPolicy(stored?.blockedSubjectIds ?? []);
  }
}
