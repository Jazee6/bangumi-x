import { applyD1Migrations, env } from "cloudflare:test";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { createApp } from "./index";

const ISSUER = "https://account.vuiki.com/api/auth";
const ORIGIN = "http://localhost:8787";
const CLIENT_ID = "test-client";
const LOGOUT_EVENTS = { "http://schemas.openid.net/event/backchannel-logout": {} };

const originalFetch = globalThis.fetch;
const db = env.DB;
const app = createApp();
const bindings = {
  DB: db,
  WEB_ORIGIN: "http://localhost:3000",
  SERVER_URL: ORIGIN,
  BETTER_AUTH_SECRET: "better-auth-test-secret-at-least-32-characters",
  EASY_AUTH_CLIENT_ID: CLIENT_ID,
  EASY_AUTH_CLIENT_SECRET: "test-client-secret",
};

let signingKey: CryptoKey;
let publicJwk: Record<string, unknown>;
/** Claims of the ID Token the fake Easy Auth issues next. */
let nextIdToken: Record<string, unknown> = {};

function encode(data: string | ArrayBuffer) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data);
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function sign(claims: Record<string, unknown>) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: ISSUER, aud: CLIENT_ID, iat: now, exp: now + 120, ...claims };
  const input = `${encode(JSON.stringify({ alg: "EdDSA", kid: "test" }))}.${encode(JSON.stringify(payload))}`;
  const signature = await crypto.subtle.sign(
    "Ed25519",
    signingKey,
    new TextEncoder().encode(input),
  );
  return `${input}.${encode(signature)}`;
}

const signLogout = (claims: Record<string, unknown>) => sign({ events: LOGOUT_EVENTS, ...claims });

async function fakeEasyAuth(input: string | URL | Request) {
  const url = new URL(input instanceof Request ? input.url : input);
  if (url.pathname === "/.well-known/openid-configuration") {
    return Response.json({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth2/authorize`,
      token_endpoint: `${ISSUER}/oauth2/token`,
      userinfo_endpoint: `${ISSUER}/oauth2/userinfo`,
      jwks_uri: `${ISSUER}/jwks`,
      id_token_signing_alg_values_supported: ["EdDSA"],
    });
  }
  if (url.pathname.endsWith("/jwks")) return Response.json({ keys: [publicJwk] });
  if (url.pathname.endsWith("/token")) {
    return Response.json({
      access_token: "access-token",
      token_type: "Bearer",
      id_token: await sign(nextIdToken),
    });
  }
  if (url.pathname.endsWith("/userinfo")) return Response.json(nextIdToken);
  throw new Error(`Unexpected request: ${url}`);
}

beforeAll(async () => {
  await applyD1Migrations(db, env.TEST_MIGRATIONS);
  const pair = (await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  signingKey = pair.privateKey;
  const jwk = (await crypto.subtle.exportKey("jwk", pair.publicKey)) as Record<string, unknown>;
  publicJwk = { ...jwk, kid: "test", alg: "EdDSA", use: "sig" };
});

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  globalThis.fetch = vi.fn(fakeEasyAuth) as unknown as typeof fetch;
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  vi.restoreAllMocks();
});

/** Signs in through the whole OAuth flow, so the test covers how the session learns its `sid`. */
async function signIn(sub: string, sid: string) {
  const started = await app.request(
    "/api/auth/sign-in/social",
    {
      method: "POST",
      headers: { Origin: bindings.WEB_ORIGIN, "Content-Type": "application/json" },
      body: JSON.stringify({ provider: "easy-auth", callbackURL: `${bindings.WEB_ORIGIN}/` }),
    },
    bindings,
  );
  const { url } = (await started.json()) as { url: string };
  const authorize = new URL(url).searchParams;
  nextIdToken = {
    sub,
    sid,
    nonce: authorize.get("nonce") ?? undefined,
    name: "Web 用户",
    email: `${sub}@example.test`,
    email_verified: true,
  };
  const query = new URLSearchParams({ code: "code", state: authorize.get("state") ?? "" });
  const finished = await app.request(
    `/api/auth/callback/easy-auth?${query}`,
    {
      headers: {
        Cookie: started.headers
          .getSetCookie()
          .map((cookie) => cookie.split(";", 1)[0])
          .join("; "),
      },
    },
    bindings,
  );
  expect(finished.headers.get("Location")).toBe(`${bindings.WEB_ORIGIN}/`);
}

async function addMiniSession(sub: string) {
  const now = Date.now();
  await db
    .prepare(
      `insert into session (id, expires_at, token, created_at, updated_at, user_agent, user_id)
       select ?1, ?2, ?1, ?3, ?3, 'Mini', user_id from account where account_id = ?4`,
    )
    .bind(`mini-${sub}`, now + 60_000, now - 5_000, sub)
    .run();
}

async function sessionsOf(sub: string) {
  const { results } = await db
    .prepare(
      `select coalesce(session.easy_auth_session_id, session.user_agent) as name from session
       join account on account.user_id = session.user_id
       where account.account_id = ? order by name`,
    )
    .bind(sub)
    .all<{ name: string }>();
  return results.map((row: { name: string }) => row.name);
}

function notify(token?: string) {
  return app.request(
    "/api/auth/backchannel-logout",
    { method: "POST", body: new URLSearchParams(token ? { logout_token: token } : {}) },
    bindings,
  );
}

describe("Easy Auth back-channel logout", () => {
  test("ends only the Web session of the named Easy Auth session", async () => {
    await signIn("one", "sid-laptop");
    await signIn("one", "sid-phone");
    await addMiniSession("one");
    expect(await sessionsOf("one")).toEqual(["Mini", "sid-laptop", "sid-phone"]);

    const response = await notify(await signLogout({ sub: "one", sid: "sid-phone" }));
    expect(response.status).toBe(204);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await sessionsOf("one")).toEqual(["Mini", "sid-laptop"]);
  });

  test("ends every Web session of the account without a sid, keeping Mini and other users", async () => {
    await signIn("all", "sid-a");
    await signIn("all", "sid-b");
    await addMiniSession("all");
    await signIn("bystander", "sid-c");

    expect((await notify(await signLogout({ sub: "all" }))).status).toBe(204);
    expect(await sessionsOf("all")).toEqual(["Mini"]);
    expect(await sessionsOf("bystander")).toEqual(["sid-c"]);
  });

  test("a replayed notification keeps sessions created after it was issued", async () => {
    await signIn("replay", "sid-later");
    const issued = Math.floor(Date.now() / 1000) - 60;
    expect((await notify(await signLogout({ sub: "replay", iat: issued }))).status).toBe(204);
    expect(await sessionsOf("replay")).toEqual(["sid-later"]);
  });

  test("rejects tokens that are not a valid notification for this application", async () => {
    await signIn("kept", "sid-kept");
    const sub = "kept";
    const now = Math.floor(Date.now() / 1000);
    const valid = await signLogout({ sub });
    const rejected: Record<string, string | undefined> = {
      missing: undefined,
      garbage: "not-a-token",
      signature: `${valid.slice(0, valid.lastIndexOf("."))}.${encode("x".repeat(64))}`,
      audience: await signLogout({ sub, aud: "another-app" }),
      issuer: await signLogout({ sub, iss: "https://evil.example" }),
      expired: await signLogout({ sub, iat: now - 300, exp: now - 180 }),
      "no expiry": await signLogout({ sub, exp: undefined }),
      "ID Token": await sign({ sub }),
      nonce: await signLogout({ sub, nonce: "n" }),
      "no subject": await signLogout({ sid: "sid-kept" }),
    };
    for (const [reason, token] of Object.entries(rejected)) {
      expect({ reason, status: (await notify(token)).status }).toEqual({ reason, status: 400 });
    }
    expect(await sessionsOf("kept")).toEqual(["sid-kept"]);
  });
});
