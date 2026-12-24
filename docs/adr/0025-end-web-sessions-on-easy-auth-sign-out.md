# End Web sessions when Easy Auth signs out

Easy Auth 支持 OIDC Back-Channel Logout 1.0：账户退出、被封禁或失去应用访问权限时，由 Easy Auth 服务端向应用发送签名的登出令牌。Bangumi X 在 `/api/auth/backchannel-logout` 接收它，删除对应的 Web 会话：

1. **按 Easy Auth 会话匹配**：Web 登录时把 ID Token 的 `sid` 存入 `session.easy_auth_session_id`。令牌带 `sid` 时只删除对应会话；只有 `sub` 时删除该账号在令牌签发前创建的全部 Web 会话，因此重放旧令牌无害，不另存 `jti`。
2. **Mini 会话不受影响**：Mini 以微信身份登录，与 Easy Auth 的登录状态无关，`easy_auth_session_id` 为空的会话一律保留。

## Consequences

- 需在 Easy Auth 中登记地址 `https://bgmx.jaze.top/api/auth/backchannel-logout`；部署顺序为先迁移 D1，再发布 Worker。
- 迁移前创建的 Web 会话没有 `sid`，不会被通知结束，最长 7 天后过期或重新登录后生效。
- 会话 Cookie 缓存为 5 分钟，收到通知后浏览器最多仍可显示登录状态 5 分钟。
