# Serve the cover proxy from a Cloudflare Snippet

合并 Worker（ADR 0017）中，`/api/images` 封面代理即使命中 `hono/cache` 的边缘缓存也要先调用一次 Worker，计入 Free Tier 每天 10 万次调用；长尾冷图与详情页大图（ADR 0018）都经过它，且每张图在每个数据中心都是一次独立调用。`jaze.top` 所在 zone 为 Pro 计划，可使用 Cloudflare Snippets：它在 Worker 之前执行，自行返回的响应不调用 Worker（见第 5 条实测），但限制为 5 ms 执行时间、2 MB 内存、32 KB 代码包、每次最多 2 个子请求，且没有绑定、环境变量与 Secrets。为此，Bangumi X 把封面代理前移到 Snippet：

1. **Snippet `bgmx_images` 只匹配 `bgmx.jaze.top` 上的 `GET /api/images`**，复刻 Worker 的 Referer 白名单（无 Referer、Web 域名及其子域、`servicewechat.com`）与上游地址白名单，命中缓存直接返回；未命中时直接请求 Bangumi 上游（沿用 `cacheEverything` 与按状态码的 TTL），写入缓存后返回，同样不调用 Worker。
2. **Worker 仍是完整实现和兜底**：非法 `url`/`size`、上游失败（保留 503 与 `Retry-After`）与非 GET 请求原样交给 Worker；旧别名域名 `s.bgmx.jaze.top/images` 不经过 Snippet。
3. **Snippet 自己维护缓存**：Snippet 访问不到 Worker 用 `caches.open("images")` 写入的命名缓存，因此在 `caches.default` 下以 `/__snippets/images?url=<上游地址>` 为键单独保存，与 Worker 的缓存互不依赖；键只含上游地址，与 Worker 一致忽略 `size`。响应带 `X-Bangumi-X-Edge: snippet-hit|snippet-miss`，用来区分是否由 Snippet 返回。
4. **部署走 Cloudflare API**：Wrangler 不支持 Snippets，代码放在 `snippets/`，由 `bun run deploy:snippets`（`scripts/deploy-snippets.ts`）上传并更新规则；规则接口整体覆盖，脚本保留不由仓库管理的其他规则。需要具备 Zone > Snippets > Edit 权限的 API 令牌。`--canary` 让规则只匹配带 `x-bgmx-snippet-canary: 1` 请求头的请求，用于上线前验证；`--disable` 关闭规则作为回滚。
5. **已在线上实测文档未写明的行为**（2026-12-19，先 canary 后全量，以 `wrangler tail` 观察）：Snippet 在 Workers 自定义域名上先于 Worker 执行；命中与未命中（缓存读取 + 上游请求 + 缓存写入）都不产生 Worker 调用，未超出子请求与执行时间限制；`fetch(request)` 回落能进入 Worker 且不再次触发 Snippet；切换全量后 90 秒内 89 次 Worker 调用中 `/api/images` 为 0（切换前抽样约占 60%）。

## Considered Options

- **同时把 Web HTML 与公开 API JSON 的缓存命中前移到 Snippet**：收益更大，但需要在 Snippet 中复刻缓存键规范化与公开/私有响应判定，且 Snippet 与 Worker 在 Workers 自定义域名上的执行顺序、同域子请求是否再次触发 Snippet 均未见文档。先以无登录态、`immutable` 的图片代理验证这些行为，再决定是否扩展。
- **WAF 规则拦截低价值爬虫**：免费、与本决定互补，但只能减少请求，不能让合法请求绕过 Worker。

## Consequences

- 部署配置不再只有根目录 `wrangler.jsonc`（修订 ADR 0017 的单一配置约定）：Worker 由 Workers Builds 部署，Snippet 需手动运行 `deploy:snippets`；Snippets 不支持 Version Management。
- Referer 与上游白名单在 `snippets/images.js` 与 `server/src/poster.ts`、`server/src/routes/images.ts` 中各有一份，修改时需同步；Snippet 没有环境变量，Web 域名写死为常量。
- 封面代理依赖 Pro 计划；降回 Free 后规则失效，请求自动回落到 Worker，行为不变，只是恢复计费调用。
