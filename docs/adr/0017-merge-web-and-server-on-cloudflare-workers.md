# Merge Web and Server on Cloudflare Workers

Bangumi X 的 Web（TanStack Start SSR、静态资源与 SEO 端点）从 EdgeOne Pages 迁移到 Cloudflare Workers，并与 Server 合并部署在同一个生产 Worker（`bangumi-x`）中，取代 ADR 0006。单一 Worker 同时承载 `bgmx.jaze.top`（Web）与 `s.bgmx.jaze.top`（Server），按请求 Host 分发到 TanStack Start 或 Hono 应用；静态资源由 Workers Static Assets 默认优先放行（免费不计入 Worker 调用额度），通过 `web/public/_headers` 为 `/assets/*` 设置长期不可变缓存。

Web 公开响应（`GET`/`HEAD`、`200`、带 `Cache-Control: public` 且无 `Set-Cookie`）在 Worker 入口显式使用 Cloudflare Cache API（`caches.default`）按标准 `max-age` 缓存，忽略请求 `Cookie` 并规范化查询参数，私有与 `no-store` 路由直接穿透；复杂软/硬过期与陈旧回退仍由下层 Server 按 ADR 0010 兜底。合并 Worker 内，Web SSR 与站点地图在服务端进程内直接调用 Server 的 Hono `app.fetch`，透传 `CF-Ray`（维持 ADR 0010 的上游限流；进程内 SSR 调用携带 `X-Bangumi-X-SSR` 时不参与维护抽样，因其与页面渲染共享单次 10 ms CPU 预算，维护仅由直接访问 Server 域名的请求——浏览器端客户端导航与 Mini——触发）与 `X-Bangumi-X-SSR`（维持 ADR 0014 不写爬虫直接访问），每次 SSR 未命中仅计 1 次 Worker 调用；浏览器端与 Mini 继续经 `https://s.bgmx.jaze.top` 访问。

## Considered Options

- **独立 Web Worker（与 Server 分离部署）**：保持运行期双 Worker 隔离，但 Workers Free Tier 的 10 万次/天调用额度为账号级共享，SSR 未命中经公网或 Service Binding 访问 Server 会额外叠加调用与维护两套部署。
- **Cloudflare Pages**：官方全栈 SSR 生态已转向 Workers Static Assets 与 `@cloudflare/vite-plugin`，不再作为首选目标。
- **物理合并 `web/` 与 `server/` 目录**：减少一层包边界，但会破坏 Server 的 Drizzle/D1、Better Auth 与独立 Vitest 边界测试隔离。

## Consequences

- 修订 ADR 0001 与 ADR 0002 的独立运行期假设，但保留两者的模块与契约边界：仓库继续维持 `web/` 与 `server/` 独立 workspace 包，Web 仍只通过 `share` 契约与 Server HTTP 接口消费数据，不直接访问 D1、R2、Better Auth 或 Bangumi 上游。
- 原地复用现有生产 Worker `bangumi-x`，保留既有 D1、R2、`IMAGES` 绑定与 Secrets，零数据迁移，切换时只需将 `bgmx.jaze.top` 指向该 Worker。
- 仓库根目录维护唯一的部署配置 `wrangler.jsonc`，由 Cloudflare Workers Builds 自动构建部署并保留本地 `wrangler deploy`；`server` 测试配置与之解耦。因 Web 与 Server 存在同名路径（如 `/subjects/:id`、`/discover/*`）且 Mini 真机调试依赖局域网端口，本地 `bun run dev` 继续保持双端口并行（Web `:3000` + Server `:8787`），仅生产合并 Worker 走进程内直调。
- 站点访问统计仅使用 Cloudflare 服务端基础指标，不引入客户端 Web Analytics，隐私说明同步移除 EdgeOne Pages；代价是 SSR 未命中时 Web 渲染与 Server 逻辑共享 Free Tier 单次 10 ms CPU 预算，且 `s.bgmx.jaze.top` 域名下无路径冲突的静态文件名也可被 Static Assets 命中。

`/api/images` 封面代理已由 ADR 0023 前移到 Cloudflare Snippet，Snippet 通过 API 单独部署，不在 `wrangler.jsonc` 中。

Server 的对外地址已由 ADR 0022 修订为 `https://bgmx.jaze.top/api`，`s.bgmx.jaze.top` 仅作为旧客户端的过渡别名保留。
