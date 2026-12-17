import { afterEach, describe, expect, it, vi } from "vitest";
import {
  acceptInvitation,
  createInvitation,
  createWorkspace,
  getWorkspace,
  listWorkspaces,
  login,
  refreshSession,
  signUp,
  type FetchLike,
} from "./backend";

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

  it("maps workspace list, create, and get result types", async () => {
    const workspace = {
      id: "ws-1",
      name: "Acme Ops",
      slug: "acme-ops",
      role: "owner" as const,
      createdAt: "2026-12-16T12:00:00Z",
    };

    expect(
      await listWorkspaces("at-1", async () => jsonResponse(200, { items: [workspace] }), API_BASE),
    ).toEqual({ kind: "ok", data: [workspace] });
    expect(await listWorkspaces("at-1", async () => jsonResponse(401, {}), API_BASE)).toEqual({
      kind: "unauthorized",
    });
    expect(
      await listWorkspaces(
        "at-1",
        async () => {
          throw new Error("down");
        },
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });

    expect(
      await createWorkspace(
        "at-1",
        { name: "Acme Ops", slug: "acme-ops" },
        async () => jsonResponse(201, workspace),
        API_BASE,
      ),
    ).toEqual({ kind: "ok", data: workspace });
    expect(
      await createWorkspace(
        "at-1",
        { name: "", slug: "-bad" },
        async () =>
          jsonResponse(400, {
            errors: [{ field: "slug", code: "invalid_slug", message: "Invalid slug" }],
          }),
        API_BASE,
      ),
    ).toEqual({
      kind: "fieldErrors",
      errors: [{ field: "slug", code: "invalid_slug", message: "Invalid slug" }],
    });
    expect(
      await createWorkspace(
        "at-1",
        { name: "Acme Ops", slug: "acme-ops" },
        async () => jsonResponse(409, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "conflict" });
    expect(
      await createWorkspace(
        "at-1",
        { name: "Acme Ops", slug: "acme-ops" },
        async () => jsonResponse(401, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "unauthorized" });
    expect(
      await createWorkspace(
        "at-1",
        { name: "Acme Ops", slug: "acme-ops" },
        async () => jsonResponse(500, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });

    expect(
      await getWorkspace("at-1", "ws-1", async () => jsonResponse(200, workspace), API_BASE),
    ).toEqual({ kind: "ok", data: workspace });
    expect(await getWorkspace("at-1", "ws-1", async () => jsonResponse(404, {}), API_BASE)).toEqual(
      { kind: "notFound" },
    );
    expect(await getWorkspace("at-1", "ws-1", async () => jsonResponse(401, {}), API_BASE)).toEqual(
      { kind: "unauthorized" },
    );
    expect(await getWorkspace("at-1", "ws-1", async () => jsonResponse(503, {}), API_BASE)).toEqual(
      { kind: "unavailable" },
    );
  });

  it("maps invitation create and accept result types", async () => {
    const invitation = {
      id: "inv-1",
      email: "bob@example.com",
      role: "editor" as const,
      expiresAt: "2026-12-23T12:00:00Z",
      token: "A".repeat(43),
    };
    const workspace = {
      id: "ws-1",
      name: "Acme Ops",
      slug: "acme-ops",
      role: "editor" as const,
      createdAt: "2026-12-16T12:00:00Z",
    };

    expect(
      await createInvitation(
        "at-1",
        "ws-1",
        { email: "bob@example.com", role: "editor" },
        async () => jsonResponse(201, invitation),
        API_BASE,
      ),
    ).toEqual({ kind: "ok", data: invitation });
    expect(
      await createInvitation(
        "at-1",
        "ws-1",
        { email: "bad", role: "editor" },
        async () =>
          jsonResponse(400, {
            errors: [{ field: "email", code: "invalid_email", message: "Invalid email" }],
          }),
        API_BASE,
      ),
    ).toEqual({
      kind: "fieldErrors",
      errors: [{ field: "email", code: "invalid_email", message: "Invalid email" }],
    });
    expect(
      await createInvitation(
        "at-1",
        "ws-1",
        { email: "bob@example.com", role: "editor" },
        async () => jsonResponse(401, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "unauthorized" });
    expect(
      await createInvitation(
        "at-1",
        "ws-1",
        { email: "bob@example.com", role: "editor" },
        async () => jsonResponse(403, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "forbidden" });
    expect(
      await createInvitation(
        "at-1",
        "ws-1",
        { email: "bob@example.com", role: "editor" },
        async () => jsonResponse(404, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "notFound" });
    expect(
      await createInvitation(
        "at-1",
        "ws-1",
        { email: "bob@example.com", role: "editor" },
        async () => jsonResponse(409, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "conflict" });
    expect(
      await createInvitation(
        "at-1",
        "ws-1",
        { email: "bob@example.com", role: "editor" },
        async () => jsonResponse(500, {}),
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });

    expect(
      await acceptInvitation(
        "at-1",
        "A".repeat(43),
        async () => jsonResponse(200, workspace),
        API_BASE,
      ),
    ).toEqual({ kind: "ok", data: workspace });
    expect(
      await acceptInvitation("at-1", "A".repeat(43), async () => jsonResponse(400, {}), API_BASE),
    ).toEqual({ kind: "invalid" });
    expect(
      await acceptInvitation("at-1", "A".repeat(43), async () => jsonResponse(401, {}), API_BASE),
    ).toEqual({ kind: "unauthorized" });
    expect(
      await acceptInvitation("at-1", "A".repeat(43), async () => jsonResponse(403, {}), API_BASE),
    ).toEqual({ kind: "forbidden" });
    expect(
      await acceptInvitation("at-1", "A".repeat(43), async () => jsonResponse(409, {}), API_BASE),
    ).toEqual({ kind: "conflict" });
    expect(
      await acceptInvitation(
        "at-1",
        "A".repeat(43),
        async () => {
          throw new TypeError("network");
        },
        API_BASE,
      ),
    ).toEqual({ kind: "unavailable" });
  });
});
