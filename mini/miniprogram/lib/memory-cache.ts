interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

export interface CacheLoadOptions {
  /** 是否同步写入本地 Storage，用于冷启动后复用热点公开页数据。 */
  persist?: boolean;
}

const STORAGE_PREFIX = "bgmx-cache:";

function readPersisted<T>(key: string, now: number): CacheEntry<T> | undefined {
  if (typeof wx === "undefined" || typeof wx.getStorageSync !== "function") return undefined;
  try {
    const raw = wx.getStorageSync(`${STORAGE_PREFIX}${key}`) as unknown;
    if (
      raw &&
      typeof raw === "object" &&
      "expiresAt" in raw &&
      "value" in raw &&
      typeof (raw as CacheEntry<T>).expiresAt === "number" &&
      (raw as CacheEntry<T>).expiresAt > now
    ) {
      return raw as CacheEntry<T>;
    }
  } catch {
    // 忽略本地存储异常，回退到正常网络加载。
  }
  return undefined;
}

function writePersisted<T>(key: string, entry: CacheEntry<T>): void {
  if (typeof wx === "undefined" || typeof wx.setStorageSync !== "function") return;
  try {
    wx.setStorageSync(`${STORAGE_PREFIX}${key}`, entry);
  } catch {
    // 存储配额不足时静默降级为仅内存缓存。
  }
}

// 按最近使用淘汰，避免搜索词、分页和章节偏移产生的键在整个运行期内持续累积。
export class MemoryCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly pending = new Map<string, Promise<unknown>>();

  constructor(private readonly maxEntries = 200) {}

  clear(): void {
    this.entries.clear();
    this.pending.clear();
  }

  get<T>(key: string, now = Date.now()): T | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (entry.expiresAt <= now) return undefined;
    this.entries.set(key, entry);
    return entry.value as T;
  }

  set<T>(key: string, value: T, ttl: number, now = Date.now()): T {
    this.entries.delete(key);
    this.entries.set(key, { expiresAt: now + ttl, value });
    for (const oldest of this.entries.keys()) {
      if (this.entries.size <= this.maxEntries) break;
      this.entries.delete(oldest);
    }
    return value;
  }

  async load<T>(
    key: string,
    ttl: number,
    loader: () => Promise<T>,
    options: CacheLoadOptions = {},
  ): Promise<T> {
    const now = Date.now();
    const cached = this.get<T>(key, now);
    if (cached !== undefined) return cached;
    if (options.persist) {
      const persisted = readPersisted<T>(key, now);
      if (persisted !== undefined) {
        this.set(key, persisted.value, Math.max(1, persisted.expiresAt - now), now);
        return persisted.value;
      }
    }
    const pending = this.pending.get(key);
    if (pending) return pending as Promise<T>;

    const request = loader()
      .then((value) => {
        const storedAt = Date.now();
        this.set(key, value, ttl, storedAt);
        if (options.persist) {
          writePersisted(key, { expiresAt: storedAt + ttl, value });
        }
        return value;
      })
      .finally(() => {
        if (this.pending.get(key) === request) this.pending.delete(key);
      });
    this.pending.set(key, request);
    return request;
  }
}

export const publicPageCache = new MemoryCache();
