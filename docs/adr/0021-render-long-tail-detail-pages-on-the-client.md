# Render long-tail detail pages on the client

2026-12-17 线上 `wrangler tail` 采样（约 5.5 分钟、206 个请求）显示：HTML 请求几乎全部来自爬虫（Claude-SearchBot、meta-webindexer、SemrushBot、DotBot），逐个抓取章节、角色与人物的长尾 ID，单数据中心的边缘 HTML 缓存（ADR 0010）基本无法命中。每次未命中都要完整 SSR：章节 p50 17 ms、角色 21 ms、人物 23 ms、条目 42 ms，最高约 80 ms；同一页面仅调用进程内 API 约 2–16 ms，开销主要在 React 渲染。持续高于 Free Tier 单次 10 ms CPU 导致部分请求被以 `exceededCpu` 终止（503），且被终止的请求 CPU 仅 9–25 ms，与 URL 无关。为此，Bangumi X 按路由类型取舍：

1. **章节、角色、人物详情只在客户端渲染**：三条路由使用 TanStack Start 选择性 SSR 的函数形式，ID 合法时 `ssr: false`，服务端只输出根布局与加载骨架（与 404 外壳同量级，约 5 ms），`loader` 与组件留到客户端执行；非法 ID 仍走 SSR，保留 404 状态码。
2. **外壳保持可索引**：服务端拿不到 `loaderData` 时不再按「不存在」处理，而是输出规范链接与 `index, follow`，`Cache-Control` 使用薄内容的 10 分钟；数据加载后由客户端按原规则更新标题、描述、JSON-LD 与 robots。避免外壳带 `noindex` 让 Google 在渲染前直接放弃索引。
3. **条目详情及其子页面、每日放送、发现、排行榜等高频与种子页面继续 SSR**，它们的 HTML 缓存命中后约 1 ms CPU。

## Considered Options

- **按公开实体目录决定**：已进入站点地图的实体继续 SSR，其余客户端渲染。更精细，但每次缓存未命中多一次 D1 读，且章节不在目录中。
- **按 UA 动态渲染**：仅对主流搜索引擎 SSR。选择性 SSR 的 `ssr` 函数只拿到 `params` 与 `search`，需要额外打通请求头，且维护爬虫名单成本高。
- **WAF 拦截低价值爬虫**：能在进入 Worker 前削减请求，但不改变单次 SSR 超限的事实，可与本决定并用。

## Consequences

- 不执行 JS 的爬虫（多数 AI 检索与 SEO 工具爬虫）只能看到这三类页面的空外壳，相关长尾页面会退出它们的索引；Googlebot 渲染 JS 后仍能看到完整内容与 JSON-LD。
- 真人首次访问这三类页面先看到骨架，再由浏览器请求 Server API：章节一次访问变为 2 次 Worker 调用，角色与人物（详情加条目关联）变为 3 次；API 命中 JSON 缓存时约 2 ms，未命中时实测 12–16 ms，仍可能超出 10 ms。不执行 JS 的爬虫只请求外壳。外壳请求本身的调用由 ADR 0022 的第二期消除。
- 客户端发现的不存在 ID 只能以 200 外壳加 `noindex, nofollow` 呈现（软 404），不再返回 404 状态码。

## 修订（ADR 0022 第二期）

- 合法 ID 的外壳改由静态资源返回，不再调用 Worker：章节一次访问只剩 1 次 Worker 调用（API），角色与人物为 2 次。
- 外壳由同类型的所有 ID 共用，第 2 条中的规范链接（以及 `og:url`）不再输出，由客户端加载数据后补上；`index, follow` 不变。
- 非法 ID 同样拿到 200 外壳，由客户端呈现为软 404，第 1 条「非法 ID 仍走 SSR 返回 404」只在请求进入 Worker 时（本地开发）成立。
