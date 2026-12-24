import { validateToken } from "better-auth/oauth2";

import {
  EASY_AUTH_DISCOVERY_URL,
  EASY_AUTH_PROVIDER_ID,
  requiredAuthConfig,
  type AuthBindings,
} from "./auth";
import { isRecord } from "./validation";

import type { D1Database } from "@cloudflare/workers-types";

const LOGOUT_EVENT = "http://schemas.openid.net/event/backchannel-logout";

interface LogoutTarget {
  subject: string;
  sessionId?: string;
  issuedAt: number;
}

/** Checks what the signature, issuer, audience and expiry do not cover. */
function parseLogoutClaims(claims: Record<string, unknown>): LogoutTarget | null {
  const { sub, sid, iat, exp, events } = claims;
  if (typeof sub !== "string" || !sub || typeof iat !== "number" || typeof exp !== "number") {
    return null;
  }
  if (sid !== undefined && typeof sid !== "string") return null;
  // A nonce or a missing event means another token, such as an ID Token.
  if ("nonce" in claims || !isRecord(events) || !isRecord(events[LOGOUT_EVENT])) return null;
  return { subject: sub, sessionId: sid, issuedAt: iat * 1000 };
}

async function verifyLogoutToken(token: string, clientId: string): Promise<LogoutTarget | null> {
  const response = await fetch(EASY_AUTH_DISCOVERY_URL);
  if (!response.ok) throw new Error(`Easy Auth discovery failed: ${response.status}`);
  const discovery = (await response.json()) as { issuer: string; jwks_uri: string };
  try {
    const { payload } = await validateToken(token, discovery.jwks_uri, {
      issuer: discovery.issuer,
      audience: clientId,
    });
    return parseLogoutClaims(payload);
  } catch (error) {
    console.warn("Easy Auth logout token rejected", String(error));
    return null;
  }
}

/**
 * Ends the Web session of one Easy Auth session, or every Web session of the account when no
 * session is named. The latter keeps sessions created after the token was issued, so replaying a
 * token is harmless. Mini sessions come from WeChat and always stay.
 */
async function endWebSessions(database: D1Database, target: LogoutTarget) {
  const ofAccount = `user_id in (select user_id from account where provider_id = ? and account_id = ?)`;
  const statement = target.sessionId
    ? database
        .prepare(`delete from session where ${ofAccount} and easy_auth_session_id = ?`)
        .bind(EASY_AUTH_PROVIDER_ID, target.subject, target.sessionId)
    : database
        .prepare(
          `delete from session where ${ofAccount}
           and easy_auth_session_id is not null and created_at < ?`,
        )
        .bind(EASY_AUTH_PROVIDER_ID, target.subject, target.issuedAt + 1000);
  await statement.run();
}

/** Receives OIDC Back-Channel Logout 1.0 notifications from Easy Auth (ADR 0025). */
export async function handleBackchannelLogout(
  token: unknown,
  bindings: AuthBindings,
): Promise<Response> {
  const config = requiredAuthConfig(bindings);
  if (!config) return new Response(null, { status: 503 });

  const target = typeof token === "string" ? await verifyLogoutToken(token, config.clientId) : null;
  if (!target) return Response.json({ error: "invalid_request" }, { status: 400 });

  await endWebSessions(config.database, target);
  return new Response(null, { status: 204 });
}
