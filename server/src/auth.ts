import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { bearer, genericOAuth } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/d1";
import { SESSION_HINT_COOKIE } from "share";

import * as schema from "./db/schema";
import type { MiniIdentityBindings } from "./mini-identity";

import type { D1Database } from "@cloudflare/workers-types";

export const EASY_AUTH_PROVIDER_ID = "easy-auth";
const EASY_AUTH_DISCOVERY_URL = "https://account.vuiki.com/.well-known/openid-configuration";

export interface AuthBindings extends MiniIdentityBindings {
  DB?: D1Database;
  WEB_ORIGIN: string;
  SERVER_URL?: string;
  BETTER_AUTH_SECRET?: string;
  EASY_AUTH_CLIENT_ID?: string;
  EASY_AUTH_CLIENT_SECRET?: string;
}

export interface AuthUser {
  id: string;
  name: string;
  image?: string | null;
  isAnonymous?: boolean | null;
}

export interface AuthSession {
  user: AuthUser;
}

export interface AuthBoundary {
  isAvailable: (bindings: AuthBindings) => boolean;
  handler: (request: Request, bindings: AuthBindings) => Promise<Response>;
  getSession: (request: Request, bindings: AuthBindings) => Promise<AuthSession | null>;
}

function requiredAuthConfig(bindings: AuthBindings) {
  if (
    !bindings.DB ||
    !bindings.SERVER_URL ||
    !bindings.BETTER_AUTH_SECRET ||
    !bindings.EASY_AUTH_CLIENT_ID ||
    !bindings.EASY_AUTH_CLIENT_SECRET
  ) {
    return null;
  }
  return {
    database: bindings.DB,
    serverUrl: bindings.SERVER_URL,
    secret: bindings.BETTER_AUTH_SECRET,
    clientId: bindings.EASY_AUTH_CLIENT_ID,
    clientSecret: bindings.EASY_AUTH_CLIENT_SECRET,
  };
}

function createBetterAuth(bindings: AuthBindings) {
  const config = requiredAuthConfig(bindings);
  if (!config) return null;

  const plugins = [
    bearer(),
    genericOAuth({
      config: [
        {
          providerId: EASY_AUTH_PROVIDER_ID,
          name: "Easy Auth",
          discoveryUrl: EASY_AUTH_DISCOVERY_URL,
          requireIdTokenVerification: true,
          clientId: config.clientId,
          clientSecret: config.clientSecret,
          scopes: ["openid", "profile", "email"],
          pkce: true,
          disableProviderLogout: true,
          overrideUserInfo: true,
          accountSubject: ({ profile }) => {
            if (typeof profile.sub !== "string" || !profile.sub) {
              throw new TypeError("Easy Auth profile is missing sub");
            }
            return profile.sub;
          },
          authentication: "basic",
        },
      ],
    }),
  ];

  return betterAuth({
    appName: "Bangumi X",
    // Better Auth keeps its default `/api/auth` base path on the API origin; SERVER_URL may carry the
    // `/api` prefix of the unified Web host, which would otherwise double it (ADR 0022).
    baseURL: new URL(config.serverUrl).origin,
    secret: config.secret,
    database: drizzleAdapter(drizzle(config.database, { schema }), {
      provider: "sqlite",
      schema,
    }),
    emailAndPassword: { enabled: false },
    session: {
      expiresIn: 7 * 24 * 60 * 60,
      cookieCache: { enabled: true, maxAge: 5 * 60 },
    },
    trustedOrigins: [bindings.WEB_ORIGIN],
    plugins,
  });
}

const authCache = new WeakMap<D1Database, NonNullable<ReturnType<typeof createBetterAuth>>>();

function getAuth(bindings: AuthBindings) {
  if (!bindings.DB) return null;
  const cached = authCache.get(bindings.DB);
  if (cached) return cached;
  const auth = createBetterAuth(bindings);
  if (auth) authCache.set(bindings.DB, auth);
  return auth;
}

const SESSION_HINT_MAX_AGE = 7 * 24 * 60 * 60;

function isDomainName(hostname: string) {
  return hostname.includes(".") && !/^[\d.]+$/.test(hostname) && !hostname.includes(":");
}

export function sharedCookieDomain(
  webOrigin: string,
  serverUrl?: string,
): { domain?: string; secure: boolean } {
  try {
    const web = new URL(webOrigin);
    const secure = web.protocol === "https:";
    if (!serverUrl) return { secure };
    const server = new URL(serverUrl);
    const webHost = web.hostname.toLowerCase();
    const serverHost = server.hostname.toLowerCase();
    // Once the API shares the Web host (ADR 0022), the hint keeps its parent-domain scope so it still
    // replaces, and can clear, the hint the former dedicated API host set.
    const sharesWebHost = serverHost === webHost && isDomainName(webHost);
    if (sharesWebHost || (serverHost !== webHost && serverHost.endsWith(`.${webHost}`))) {
      return { domain: `.${webHost}`, secure: secure && server.protocol === "https:" };
    }
    return { secure: secure && server.protocol === "https:" };
  } catch {
    return { secure: false };
  }
}

function formatSessionHintCookie(value: "1" | "", bindings: AuthBindings): string {
  const { domain, secure } = sharedCookieDomain(bindings.WEB_ORIGIN, bindings.SERVER_URL);
  const parts = [
    `${SESSION_HINT_COOKIE}=${value}`,
    "Path=/",
    "SameSite=Lax",
    `Max-Age=${value === "1" ? SESSION_HINT_MAX_AGE : 0}`,
  ];
  if (domain) parts.push(`Domain=${domain}`);
  if (secure) parts.push("Secure");
  return parts.join("; ");
}

function requestHasSessionHint(request: Request): boolean {
  const cookie = request.headers.get("Cookie");
  if (!cookie) return false;
  return cookie.split(";").some((part) => part.trim() === `${SESSION_HINT_COOKIE}=1`);
}

function getSetCookies(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & { getSetCookie?: () => string[] };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    return withGetSetCookie.getSetCookie();
  }
  const single = headers.get("Set-Cookie");
  return single ? [single] : [];
}

function hasActiveSessionCookie(headers: Headers): boolean {
  return getSetCookies(headers).some((cookie) => {
    const [pair] = cookie.split(";");
    if (!pair) return false;
    const eqIndex = pair.indexOf("=");
    if (eqIndex <= 0) return false;
    const name = pair.slice(0, eqIndex).trim();
    const val = pair.slice(eqIndex + 1).trim();
    const isSessionCookie =
      name === "better-auth.session_token" || name === "__Secure-better-auth.session_token";
    if (!isSessionCookie) return false;
    return val.length > 0 && !/max-age\s*=\s*0\b/i.test(cookie);
  });
}

async function applySessionHintCookie(
  request: Request,
  response: Response,
  bindings: AuthBindings,
): Promise<Response> {
  const pathname = new URL(request.url).pathname;
  let action: "set" | "clear" | null = null;

  if (pathname.endsWith("/sign-out") && response.ok) {
    action = "clear";
  } else if (hasActiveSessionCookie(response.headers)) {
    action = "set";
  } else if (pathname.endsWith("/get-session") && response.ok) {
    try {
      const payload = (await response.clone().json()) as { session?: unknown } | null;
      if (payload && typeof payload === "object" && payload.session) {
        if (!requestHasSessionHint(request)) action = "set";
      } else if (requestHasSessionHint(request)) {
        action = "clear";
      }
    } catch {
      // Non-JSON responses leave the hint cookie untouched.
    }
  }

  if (!action) return response;
  const headers = new Headers(response.headers);
  headers.append("Set-Cookie", formatSessionHintCookie(action === "set" ? "1" : "", bindings));
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const productionAuthBoundary: AuthBoundary = {
  isAvailable: (bindings) => requiredAuthConfig(bindings) !== null,
  handler: async (request, bindings) => {
    const auth = getAuth(bindings);
    if (!auth)
      return Response.json(
        { code: "AUTH_UNAVAILABLE", message: "当前环境不支持登录。" },
        { status: 503 },
      );
    const response = await auth.handler(request);
    return applySessionHintCookie(request, response, bindings);
  },
  getSession: async (request, bindings) => {
    const auth = getAuth(bindings);
    if (!auth) return null;
    return (await auth.api.getSession({ headers: request.headers })) as AuthSession | null;
  },
};
