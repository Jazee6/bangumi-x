# Retire the R2 cover mirror

ADR 0018 把每日放送、本年度热门与排行榜的高频封面镜像到 R2，经公开自定义域名（`MEDIA_PUBLIC_URL`）直出，目的是让这些图片绕过 Worker、不计调用。ADR 0023 之后，`/api/images` 的全部请求（命中与未命中）都由 Snippet 在 Worker 之前处理，镜像的主要收益消失，而它的开销仍在：三个种子接口每次缓存未命中都要按封面地址查询 D1 的 `poster_mirror` 表，未镜像的封面还会在 `waitUntil` 中下载原图、计算 SHA-256 并写入 R2，与请求共享 Free Tier 单次 10 ms CPU 预算；页面还要额外连接一个媒体域名。为此，Bangumi X 退役封面镜像：

1. **停止镜像写入与地址改写**：种子接口直接返回 `/api/images` 代理地址，不再读写 `poster_mirror`，也不再向 R2 写入 `covers/*`。
2. **R2 只承载番迹用户头像**：头像是用户上传内容的唯一副本，Snippet 无法持久保存数据，`avatars/*` 与 `MEDIA_PUBLIC_URL` 保持不变。
3. **已有数据暂留**：R2 中的 `covers/*` 对象与 `poster_mirror` 表先保留，等仍引用镜像地址的 HTML 与 JSON 缓存（最长一天，浏览器与爬虫可能更久）自然过期后再删除对象并以迁移删表。
4. **数据清理**（2026-12-26）：已删除全部 `covers/*` 对象，并以迁移 `0006_drop_poster_mirror` 删除 `poster_mirror` 表。

## Considered Options

- **保留镜像作为保险**：Bangumi 图床故障时热门封面仍可显示；若降回 Free 计划，热门封面仍不调用 Worker。前者在 Snippet 的边缘缓存与上游 `cacheEverything` 缓存下影响有限，后者届时可重新评估，均不足以抵消持续的 D1 与 CPU 开销。

## Consequences

- 每日放送、本年度热门与排行榜接口的缓存未命中少一次 D1 读取，且不再有后台抓图与 R2 写入。
- 热门封面与长尾封面统一经 Snippet 缓存，各数据中心各自冷启动（Cache API 只在当前数据中心生效），冷数据中心的首次请求回源 Bangumi 图床。
- 封面不再依赖 R2 的跨数据中心持久副本；若 Snippet 规则失效（如降回 Free），所有封面请求回落到 Worker。
