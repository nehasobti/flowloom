import { describe, expect, it } from "vitest";
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  clearSessionCookies,
  setSessionCookies,
  type SessionCookieSpec,
} from "./session-cookies";

describe("session-cookies", () => {
  it("sets HttpOnly, Secure, SameSite=Lax, Path=/ cookies with token expiry", () => {
    const recorded: SessionCookieSpec[] = [];
    const store = {
      set(spec: SessionCookieSpec) {
        recorded.push(spec);
      },
    };

    const expiresAt = "2026-12-16T12:15:00.000Z";
    const refreshTokenExpiresAt = "2027-01-15T12:00:00.000Z";

    setSessionCookies(store, {
      accessToken: "at-value",
      expiresAt,
      refreshToken: "rt-value",
      refreshTokenExpiresAt,
    });

    expect(recorded).toHaveLength(2);
    expect(recorded[0]).toEqual({
      name: ACCESS_TOKEN_COOKIE,
      value: "at-value",
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(expiresAt),
    });
    expect(recorded[1]).toEqual({
      name: REFRESH_TOKEN_COOKIE,
      value: "rt-value",
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
      expires: new Date(refreshTokenExpiresAt),
    });
  });

  it("clears both cookies with epoch expiry and matching security attributes", () => {
    const recorded: SessionCookieSpec[] = [];
    const store = {
      set(spec: SessionCookieSpec) {
        recorded.push(spec);
      },
    };

    clearSessionCookies(store);

    expect(recorded).toEqual([
      {
        name: ACCESS_TOKEN_COOKIE,
        value: "",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        expires: new Date(0),
      },
      {
        name: REFRESH_TOKEN_COOKIE,
        value: "",
        httpOnly: true,
        secure: true,
        sameSite: "lax",
        path: "/",
        expires: new Date(0),
      },
    ]);
  });
});
