# Reduce Cloudflare Free Tier service overhead

在合并 Web 与 Server 为单 Worker（ADR 0017）之后，Cloudflare Free Tier 的 10 万次/天 Worker 调用、单次 10 ms CPU 与 D1 读写行数成为共同约束。为显著压降服务开销，Bangumi X 做出四项架构取舍：

1. **退役「直接访问」与章节带入（修订 ADR 0014）**：移除 Web 端 `POST /visits` 上报以及实体详情接口（条目、章节、角色、人物）在常规公开请求上的目录写入。`公开实体目录` 仅由种子来源（每日放送、本年度热门、排行榜、公开收藏列表）与每小时维护带入的主要角色与核心人物驱动，使所有实体详情常规流量 0 D1 读写，并消除角色/人物详情为判定可索引性而重复拉取与解析 `/subjects` 的 CPU 开销；历史已写入的 `direct_access` 行在库中保持不动。
2. **为目录种子扫描补充覆盖索引（修订 ADR 0014）**：在 `public_entity_directory` 上新增 `(resource_type, discovery_source, first_discovered_at, external_id)` 覆盖索引，接受每次目录写入从 2 棵 B-tree 增至 3 棵（按 ADR 0015 上限每日多写约 1k 行），换取消除 `listSeedSubjects` 每小时对全量条目分区的反复扫描。
3. **Web 匿名「公开浏览」零会话请求**：Server 在登录、退出与会话失效时同步维护父域非 `HttpOnly` 轻量登录态提示 Cookie（不包含任何凭据或用户信息，保留 ADR 0002 信任边界）；Web 在公开页面仅当存在该提示时才调用 `get-session`，配合 Better Auth 的 5 分钟 `cookieCache`，消除全站匿名访客的无效 Worker 调用并减少已登录用户的 D1 会话读取。
4. **保留防墙 `/images` 代理并引入 R2 热图与头像直链**：维持 ADR 0001 的图片代理边界以解决国内访问 Bangumi 封面受阻问题，条目封面统一由原图经 Bangumi `/r/{width}/` 缩放为两档——所有列表/卡片与 R2 热图镜像统一 `400px`（跨页面 100% 复用缓存），条目与章节详情页使用 `600px` 兼顾清晰度与体积；同时复用 R2 公开自定义域名承载番迹用户头像（`/avatars/*`）与高频种子条目封面镜像（`/covers/*`，仅限每日放送、本年度热门与排行榜），使高频图片与头像绕过 Worker（0 调用），长尾冷图与详情图继续走带防盗链与 1 年 `immutable` 缓存的 `/images` 代理，JSON-LD 的图片地址直出上游原图避免海外爬虫消耗额度。

## Consequences

- 不在种子来源与维护带入范围内的长尾条目、角色与人物不再因单次访问进入站点地图，但仍可正常访问并经站内链接被搜索引擎抓取。
- Better Auth `cookieCache` 引入最长 5 分钟的跨端会话撤销传播延迟（例如番迹合并后另一端缓存同步）；同端登出与登录会立即更新提示 Cookie 并刷新会话。
- 未配置 `MEDIA_PUBLIC_URL`（例如本地开发或切换前的生产环境）时，头像自动回退到 `/mini/avatars/:file`、热图自动回退到 `/images`，零停机平滑切换。

第 4 条中的 R2 封面镜像（`/covers/*`）已由 ADR 0024 退役，`/api/images` 代理由 ADR 0023 前移到 Snippet；R2 公开域名只承载番迹用户头像。
