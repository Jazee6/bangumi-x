import { useQuery, type QueryClient } from "@tanstack/react-query";
import { createAuthClient } from "better-auth/react";

import { isAllowedAuthReturnPath, SESSION_HINT_COOKIE } from "share";

import { authBaseUrl } from "@/lib/server-url";
import { useHydrated } from "@/lib/use-hydrated";

export const authClient = createAuthClient({
  baseURL: authBaseUrl,
  fetchOptions: { credentials: "include" },
});

export const AUTH_SESSION_QUERY_KEY = ["auth", "session"] as const;
const SESSION_STALE_TIME = 5 * 60 * 1000;

export type ClientSession = NonNullable<Awaited<ReturnType<typeof authClient.getSession>>["data"]>;

export function hasSessionHint(): boolean {
  if (typeof document === "undefined") return false;
  return document.cookie.split(";").some((part) => part.trim() === `${SESSION_HINT_COOKIE}=1`);
}

function clearClientSessionHint() {
  if (typeof document === "undefined") return;
  document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`;
  if (typeof window !== "undefined") {
    const host = window.location.hostname;
    if (host.includes(".")) {
      document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; Domain=.${host}; Max-Age=0; SameSite=Lax`;
    }
  }
}

async function fetchSession(): Promise<ClientSession | null> {
  const result = await authClient.getSession();
  if (result.error) return null;
  return result.data ?? null;
}

/**
 * 匿名公开浏览默认不发 `/api/auth/get-session`：仅当存在父域登录态提示 Cookie 或路由明确要求
 * `eager: true`（如 `/collections`、`/progress`）时才向 Server 校验会话（ADR 0018）。
 */
export function useHydratedSession(options?: { eager?: boolean }) {
  const hydrated = useHydrated();
  const shouldFetch = hydrated && (Boolean(options?.eager) || hasSessionHint());
  const query = useQuery({
    queryKey: AUTH_SESSION_QUERY_KEY,
    queryFn: fetchSession,
    enabled: shouldFetch,
    staleTime: SESSION_STALE_TIME,
    refetchOnWindowFocus: false,
  });

  if (!hydrated) {
    return { data: null as ClientSession | null, isPending: true };
  }
  if (!shouldFetch) {
    return { data: null as ClientSession | null, isPending: false };
  }
  return {
    data: query.data ?? null,
    isPending: query.isPending,
  };
}

export async function signOutSession(queryClient: QueryClient) {
  const result = await authClient.signOut();
  if (!result.error) {
    clearClientSessionHint();
    queryClient.setQueryData(AUTH_SESSION_QUERY_KEY, null);
  }
  return result;
}

export function safeReturnTarget(value: string) {
  if (typeof window === "undefined") return "/";
  try {
    const target = new URL(value, window.location.origin);
    if (target.origin === window.location.origin && isAllowedAuthReturnPath(target.pathname)) {
      return `${target.pathname}${target.search}`;
    }
  } catch {
    // Fall through to the safe home route.
  }
  return "/";
}

export async function beginLogin(returnTo: string) {
  if (typeof window === "undefined") return;
  const callbackURL = new URL(safeReturnTarget(returnTo), window.location.origin).toString();
  const errorCallbackURL = new URL("/?authError=login", window.location.origin).toString();
  const result = await authClient.signIn.social({
    provider: "easy-auth",
    callbackURL,
    errorCallbackURL,
  });
  if (result.error) throw new Error("登录暂时无法完成，请重试。");
}
