# Serve the API under the Web host

ADR 0021 把章节、角色、人物详情改为客户端渲染后，外壳仍需一次 Worker 调用（约 5 ms CPU）。Workers Static Assets 能以 `_redirects` 的 200 代理把这些路径直接指向静态外壳，不调用 Worker、不计额度，但其规则只按路径匹配、不支持按域名区分；而合并 Worker（ADR 0017）中 `s.bgmx.jaze.top` 的 API 恰好使用相同路径（`/characters/:id` 等），规则会同时吞掉 API。为此，Bangumi X 把 API 迁到 Web 域名下的 `/api` 前缀，分两期完成：

1. **API 以 `https://bgmx.jaze.top/api` 对外（修订 ADR 0017）**：`SERVER_URL` 改为该地址。Worker 入口把 Web 域名下的 `/api/*` 去掉前缀后交给 Hono，`/api/auth/*` 是 Better Auth 在 Server 内的固定基础路径，原样转交；SSR 进程内调用使用同一映射。Better Auth 的 `baseURL` 取 `SERVER_URL` 的 origin，避免前缀重复，OAuth 回调变为 `https://bgmx.jaze.top/api/auth/...`。
2. **Server 对外生成的绝对地址以 `SERVER_URL` 为基准**：图片代理等链接在请求 origin 与 `SERVER_URL` 一致时使用带 `/api` 的基址，否则沿用请求 origin，使新旧域名各自生成可用链接且不依赖可伪造的请求头。`/images` 与 `/api/images` 都被识别为代理地址；早期以 `SERVER_URL` 绝对地址保存的头像同时识别新旧两种前缀。
3. **同源后的会话与来源校验**：登录态提示 Cookie 在 API 与 Web 同主机时仍写到父域，以便覆盖和清除旧 API 域名写下的提示。浏览器同源 GET 不带 `Origin`，账号关联状态接口在缺少 `Origin` 时接受 `Sec-Fetch-Site: same-origin` 且请求本身位于 Web origin 的请求。
4. **第一期保留 `s.bgmx.jaze.top` 为别名**：旧版小程序与旧页面脚本继续可用；Web 与新版小程序改用新地址。
5. **第二期：静态外壳**（2026-12-18，新版小程序发布后上线）：构建时以 `X-TSS_SHELL` 请求头预渲染 `/chapters/1`、`/characters/1`、`/persons/1`，生成 `/_shells/{chapters,characters,persons}.html`。服务端在该请求头下只执行根路由的 `loader`，与 SPA 模式相同，但不启用 SPA 模式，避免它把开发服务器也变成只出外壳，以及自动预渲染其他静态路由。每类外壳带各自的根布局与加载骨架，hydration 后由客户端路由到真实 ID；外壳不输出 canonical 与 `og:url`。`web/_redirects` 以 `/chapters/:id /_shells/chapters 200` 等规则代理这三类路径，外壳请求不再调用 Worker：
   - 用 `:id` 而非 `*`，只匹配一段，别名域名上 `/persons/:id/subjects` 等嵌套 API 仍进入 Worker；单段的旧 API 路径会被外壳截走，旧版小程序的这三类详情页因此失效。
   - 目标不带 `.html`，否则会被 `html_handling` 先 307 到去扩展名的地址。
   - 规则在 `vite build` 之后才复制进 `dist/client`：预渲染请求同样经过静态资源路由，规则提前存在会把预渲染请求代理到尚未生成的外壳。
   - 外壳使用静态资源默认的 `Cache-Control: public, max-age=0, must-revalidate` 与 ETag，不再是 10 分钟薄缓存；重新校验不调用 Worker。

   别名域名待旧版小程序流量消失后下线。

6. **别名下线**（2026-12-26）：解绑 Worker 的 `s.bgmx.jaze.top` 自定义域名，并移除 Worker 入口对该主机的分发，旧版小程序不再可用。早期头像地址仍以该域名为前缀存储，读取时继续改写为 `MEDIA_PUBLIC_URL` 地址。

## Considered Options

- **Zone Transform Rule 按域名把三类路径改写到静态外壳**：不改 API，但规则不在仓库中，且「改写后再匹配静态资源」的执行顺序未经文档确认。
- **拆回两个 Worker**：推翻 ADR 0017，SSR 无法进程内调用 API，开销更高。

## Consequences

- Better Auth 会话 Cookie 原先只属于 `s.bgmx.jaze.top`，迁移后 Web 用户需重新登录一次；登录态提示 Cookie 会在首次会话校验后自动纠正。
- 部署前需在 Easy Auth 登记新的回调地址，新版小程序发布前需在微信后台把 `bgmx.jaze.top` 加入 request 与 uploadFile 合法域名。
- Web 端 API 请求变为同源，带 JSON 请求体的写请求不再产生 CORS 预检调用。
- Server 的 `/auth/status` 在 Web 域名下被 `/api/auth/*` 覆盖而不可达，仅保留在别名域名与本地开发；客户端不依赖该接口。
