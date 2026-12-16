import { describe, expect, it, vi } from "vitest";
import { resolveProxySession } from "./proxy-session";
import type { FetchLike } from "./backend";

function makeJwtWithExp(expSeconds: number): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify({ sub: "user-1", exp: expSeconds })).toString(
    "base64url",
  );
  return `${header}.${body}.sig`;
}

function makeAbortableHangingFetch(): FetchLike {
  return (_input, init) =>
    new Promise((_resolve, reject) => {
      const signal = init?.signal;
      if (!signal) {
        return;
      }
      if (signal.aborted) {
        reject(signal.reason);
        return;
      }
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    });
}

describe("resolveProxySession", () => {
  const nowMs = Date.UTC(2026, 11, 16, 12, 0, 0);
  const nowSeconds = Math.floor(nowMs / 1000);
  const apiBaseUrl = "http://api.test";

  it("does not call the backend when the access token is fresh", async () => {
    const fetchMock = vi.fn<FetchLike>();
    const decision = await resolveProxySession({
      accessToken: makeJwtWithExp(nowSeconds + 300),
      refreshToken: "rt-1",
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
    });

    expect(decision).toEqual({ action: "none", hasSession: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("refreshes and returns new cookies when the access token is near expiry", async () => {
    const newTokens = {
      accessToken: makeJwtWithExp(nowSeconds + 900),
      expiresAt: "2026-12-16T12:15:00Z",
      refreshToken: "rt-2",
      refreshTokenExpiresAt: "2027-01-15T12:00:00Z",
    };
    const fetchMock = vi.fn<FetchLike>(
      async () =>
        new Response(JSON.stringify({ ...newTokens, tokenType: "Bearer" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const decision = await resolveProxySession({
      accessToken: makeJwtWithExp(nowSeconds + 30),
      refreshToken: "rt-1",
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
    });

    expect(decision).toEqual({ action: "set", tokens: newTokens, hasSession: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears both cookies when refresh returns 400", async () => {
    const fetchMock = vi.fn<FetchLike>(
      async () =>
        new Response(JSON.stringify({ status: 400, title: "Invalid refresh token" }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const decision = await resolveProxySession({
      accessToken: undefined,
      refreshToken: "rt-expired",
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
    });

    expect(decision).toEqual({ action: "clear", hasSession: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("clears both cookies when refresh returns 401", async () => {
    const fetchMock = vi.fn<FetchLike>(
      async () =>
        new Response(JSON.stringify({ status: 401, title: "Unauthorized" }), {
          status: 401,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const decision = await resolveProxySession({
      accessToken: undefined,
      refreshToken: "rt-rejected",
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
    });

    expect(decision).toEqual({ action: "clear", hasSession: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps cookies and marks session degraded when refresh returns 500", async () => {
    const fetchMock = vi.fn<FetchLike>(
      async () =>
        new Response(JSON.stringify({ status: 500, title: "Internal error" }), {
          status: 500,
          headers: { "Content-Type": "application/json" },
        }),
    );

    const decision = await resolveProxySession({
      accessToken: makeJwtWithExp(nowSeconds + 30),
      refreshToken: "rt-1",
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
    });

    expect(decision).toEqual({ action: "none", hasSession: true, degraded: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps cookies and marks session degraded on refresh network error", async () => {
    const fetchMock = vi.fn<FetchLike>(async () => {
      throw new TypeError("fetch failed");
    });

    const decision = await resolveProxySession({
      accessToken: makeJwtWithExp(nowSeconds + 30),
      refreshToken: "rt-1",
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
    });

    expect(decision).toEqual({ action: "none", hasSession: true, degraded: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps cookies and marks session degraded when refresh times out", async () => {
    const fetchMock = vi.fn<FetchLike>(makeAbortableHangingFetch());

    const decision = await resolveProxySession({
      accessToken: makeJwtWithExp(nowSeconds + 30),
      refreshToken: "rt-1",
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
      refreshTimeoutMs: 50,
    });

    expect(decision).toEqual({ action: "none", hasSession: true, degraded: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("does nothing and reports no session when there is no refresh cookie", async () => {
    const fetchMock = vi.fn<FetchLike>();
    const decision = await resolveProxySession({
      accessToken: undefined,
      refreshToken: undefined,
      nowMs,
      fetchImpl: fetchMock,
      apiBaseUrl,
    });

    expect(decision).toEqual({ action: "none", hasSession: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
