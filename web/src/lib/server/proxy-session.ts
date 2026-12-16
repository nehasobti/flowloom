import { refreshSession, type FetchLike } from "./backend";
import { isAccessTokenExpiringSoon } from "./jwt-exp";
import type { SessionTokens } from "./session-cookies";

export interface ProxySessionInput {
  accessToken: string | undefined;
  refreshToken: string | undefined;
  nowMs?: number;
  fetchImpl?: FetchLike;
  apiBaseUrl?: string;
  refreshTimeoutMs?: number;
}

export type ProxySessionDecision =
  | { action: "none"; hasSession: boolean; degraded?: boolean }
  | { action: "set"; tokens: SessionTokens; hasSession: true }
  | { action: "clear"; hasSession: false };

export async function resolveProxySession(input: ProxySessionInput): Promise<ProxySessionDecision> {
  const {
    accessToken,
    refreshToken,
    nowMs = Date.now(),
    fetchImpl,
    apiBaseUrl,
    refreshTimeoutMs,
  } = input;

  if (accessToken && !isAccessTokenExpiringSoon(accessToken, nowMs)) {
    return { action: "none", hasSession: true };
  }

  if (!refreshToken) {
    return { action: "none", hasSession: false };
  }

  const refreshed = await refreshSession(refreshToken, fetchImpl, apiBaseUrl, refreshTimeoutMs);
  if (refreshed.kind === "ok") {
    return { action: "set", tokens: refreshed.data, hasSession: true };
  }
  if (refreshed.kind === "unauthorized") {
    return { action: "clear", hasSession: false };
  }

  return { action: "none", hasSession: true, degraded: true };
}
