# Never share promises across Worker requests

合并 Worker（ADR 0017）后，上游客户端在 isolate 内只创建一次，其中的并发闸门（4 个槽位，排队的前台请求 `await` 由其他请求 `release()` 解决的 Promise）与缓存未命中去重（`inFlight` Map 让同 URL 的请求 `await` 另一请求发起的抓取）都让一个请求等待另一个请求的 I/O。Workers 运行时会把这样的请求判定为 hung 并立即以 500 终止；而发起请求被取消时 `finally` 不再执行，槽位永久泄漏，此后该实例的前台请求全部挂起直至被取消。2026-12-13 线上实测 2 分钟内 74 个请求仅 2 个成功。为此，Bangumi X 规定：

1. **跨请求存活的对象不持有可被 `await` 的共享 Promise 或 I/O 句柄**：上游客户端不再限制并发，只保留每分钟与每小时的计数预算，超出时直接返回限流；Cache Storage 句柄每次调用时重新 `caches.open`。
2. **缓存未命中不去重**：同一键的并发未命中各自抓取，由 Cache Storage 吸收后续请求。
3. **每次上游尝试设 4 秒超时且超时不重试**（`AbortSignal.timeout`）：挂起的上游响应不能让 Worker 请求一直占用；上游故障时访客最多约 4 秒即得到错误或回退的旧缓存，而非等两次超时（5xx 与 429 仍重试一次）。

4. **上游故障以 503 + `Retry-After` 对外**：上游不可用的 API 错误由 502 改为 503（`Retry-After: 120`），上游预算耗尽的 429 带 `Retry-After: 60`；SSR 页面因此渲染失败（500）时，Worker 入口改写为 503 并带上渲染期间收到的最长 `Retry-After`、`Cache-Control: no-store`，让爬虫当作临时故障稍后重访。

## Considered Options

- **把闸门与去重限定在单个请求内**：安全但收益有限：单次请求内的上游调用本来就少，并发与重复主要来自不同请求。
- **用 Durable Object 做全局并发与去重**：能真正跨实例协调，但增加每次上游调用的往返与 Free Tier 用量。

## Consequences

- 同一实例上的突发并发可能对同一 URL 产生少量重复上游请求，仍受每分钟 30 次预算约束。
- 后台任务不再因前台占满槽位被拒绝，只受每分钟一半预算和维护每小时上限约束。
