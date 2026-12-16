import { afterEach, describe, expect, it, vi } from "vitest";
import { login, refreshSession, signUp, type FetchLike } from "./backend";

const API_BASE = "http://api.test";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("backend client", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("maps login 200, 401, 500, and network errors without logging anything", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const okFetch: FetchLike = async () =>
      jsonResponse(200, {
        accessToken: "at-1",
        tokenType: "Bearer",
        expiresAt: "2026-12-16T12:15:00Z",
        refreshToken: "rt-1",
        refreshTokenExpiresAt: "2027-01-15T12:00:00Z",
      });
    const okResult = await login(
      { email: "a@example.com", password: "correct-password-123" },
      okFetch,
      API_BASE,
    );
    expect(okResult).toEqual({
      kind: "ok",
      data: {
        accessToken: "at-1",
        expiresAt: "2026-12-16T12:15:00Z",
        refreshToken: "rt-1",
        refreshTokenExpiresAt: "2027-01-15T12:00:00Z",
      },
    });

    const unauthFetch: FetchLike = async () =>
      jsonResponse(401, { status: 401, title: "Invalid credentials" });
    expect(
      await login({ email: "a@example.com", password: "wrong-password" }, unauthFetch, API_BASE),
    ).toEqual({ kind: "unauthorized" });

    const serverErrFetch: FetchLike = async () =>
      jsonResponse(500, { status: 500, title: "Internal error" });
    expect(
      await login(
        { email: "a@example.com", password: "correct-password-123" },
        serverErrFetch,
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });

    const networkErrFetch: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };
    expect(
      await login(
        { email: "a@example.com", password: "correct-password-123" },
        networkErrFetch,
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });

    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("maps signup 201, 400 fieldErrors, 409 conflict, 500, and network errors without logging", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const okFetch: FetchLike = async () =>
      jsonResponse(201, {
        id: "user-1",
        email: "alice@example.com",
        displayName: "Alice",
        createdAt: "2026-12-16T12:00:00Z",
      });
    expect(
      await signUp(
        { email: "alice@example.com", password: "strong-password-123", displayName: "Alice" },
        okFetch,
        API_BASE,
      ),
    ).toEqual({
      kind: "ok",
      data: {
        id: "user-1",
        email: "alice@example.com",
        displayName: "Alice",
        createdAt: "2026-12-16T12:00:00Z",
      },
    });

    const validationFetch: FetchLike = async () =>
      jsonResponse(400, {
        status: 400,
        title: "Validation failed",
        errors: [
          { field: "email", code: "invalid_email", message: "Invalid email" },
          { field: "password", code: "invalid_password", message: "Too short" },
        ],
      });
    expect(
      await signUp(
        { email: "bad", password: "short", displayName: "Alice" },
        validationFetch,
        API_BASE,
      ),
    ).toEqual({
      kind: "fieldErrors",
      errors: [
        { field: "email", code: "invalid_email", message: "Invalid email" },
        { field: "password", code: "invalid_password", message: "Too short" },
      ],
    });

    const conflictFetch: FetchLike = async () =>
      jsonResponse(409, { status: 409, title: "Conflict" });
    expect(
      await signUp(
        { email: "alice@example.com", password: "strong-password-123", displayName: "Alice" },
        conflictFetch,
        API_BASE,
      ),
    ).toEqual({ kind: "conflict" });

    const serverErrFetch: FetchLike = async () => jsonResponse(503, {});
    expect(
      await signUp(
        { email: "alice@example.com", password: "strong-password-123", displayName: "Alice" },
        serverErrFetch,
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });

    const networkErrFetch: FetchLike = async () => {
      throw new Error("ECONNREFUSED");
    };
    expect(
      await signUp(
        { email: "alice@example.com", password: "strong-password-123", displayName: "Alice" },
        networkErrFetch,
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });

    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("maps refresh 400, 401, 500, network errors, and timeouts without logging", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const badReqFetch: FetchLike = async () =>
      jsonResponse(400, { status: 400, title: "Invalid refresh token" });
    expect(await refreshSession("rt-bad", badReqFetch, API_BASE)).toEqual({
      kind: "unauthorized",
    });

    const unauthFetch: FetchLike = async () =>
      jsonResponse(401, { status: 401, title: "Unauthorized" });
    expect(await refreshSession("rt-unauth", unauthFetch, API_BASE)).toEqual({
      kind: "unauthorized",
    });

    const serverErrFetch: FetchLike = async () =>
      jsonResponse(500, { status: 500, title: "Internal error" });
    expect(await refreshSession("rt-1", serverErrFetch, API_BASE)).toEqual({
      kind: "unavailable",
    });

    const networkErrFetch: FetchLike = async () => {
      throw new TypeError("fetch failed");
    };
    expect(await refreshSession("rt-1", networkErrFetch, API_BASE)).toEqual({
      kind: "unavailable",
    });

    const hangingFetch: FetchLike = (_input, init) =>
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
    expect(await refreshSession("rt-1", hangingFetch, API_BASE, 50)).toEqual({
      kind: "unavailable",
    });

    expect(logSpy).not.toHaveBeenCalled();
    expect(errorSpy).not.toHaveBeenCalled();
    expect(warnSpy).not.toHaveBeenCalled();
  });
});
