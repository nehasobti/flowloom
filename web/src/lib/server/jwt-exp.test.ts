import { describe, expect, it } from "vitest";
import { isAccessTokenExpiringSoon, readJwtExp } from "./jwt-exp";

function makeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${header}.${body}.signature`;
}

describe("jwt-exp", () => {
  const nowMs = Date.UTC(2026, 11, 16, 12, 0, 0);
  const nowSeconds = Math.floor(nowMs / 1000);

  it("reads exp from a valid JWT payload", () => {
    const token = makeJwt({ sub: "user-1", exp: nowSeconds + 600 });
    expect(readJwtExp(token)).toBe(nowSeconds + 600);
    expect(isAccessTokenExpiringSoon(token, nowMs)).toBe(false);
  });

  it("treats expired and near-expiry tokens as expiring soon", () => {
    const expired = makeJwt({ exp: nowSeconds - 10 });
    const withinWindow = makeJwt({ exp: nowSeconds + 30 });
    const atBoundary = makeJwt({ exp: nowSeconds + 60 });
    const outsideWindow = makeJwt({ exp: nowSeconds + 61 });

    expect(isAccessTokenExpiringSoon(expired, nowMs)).toBe(true);
    expect(isAccessTokenExpiringSoon(withinWindow, nowMs)).toBe(true);
    expect(isAccessTokenExpiringSoon(atBoundary, nowMs)).toBe(true);
    expect(isAccessTokenExpiringSoon(outsideWindow, nowMs)).toBe(false);
  });

  it("treats malformed tokens and tokens missing exp as expired", () => {
    const missingExp = makeJwt({ sub: "user-1" });
    const nonNumericExp = makeJwt({ exp: "not-a-number" });

    expect(readJwtExp(missingExp)).toBeNull();
    expect(readJwtExp(nonNumericExp)).toBeNull();
    expect(readJwtExp("not-a-jwt")).toBeNull();
    expect(readJwtExp("a.!!!.c")).toBeNull();
    expect(readJwtExp("a.e30")).toBeNull();

    expect(isAccessTokenExpiringSoon(missingExp, nowMs)).toBe(true);
    expect(isAccessTokenExpiringSoon("not-a-jwt", nowMs)).toBe(true);
    expect(isAccessTokenExpiringSoon(undefined, nowMs)).toBe(true);
  });
});
