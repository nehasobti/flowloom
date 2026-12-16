export const ACCESS_TOKEN_COOKIE = "fl_at";
export const REFRESH_TOKEN_COOKIE = "fl_rt";

export interface SessionTokens {
  accessToken: string;
  expiresAt: string;
  refreshToken: string;
  refreshTokenExpiresAt: string;
}

export interface SessionCookieSpec {
  name: string;
  value: string;
  httpOnly: true;
  secure: true;
  sameSite: "lax";
  path: "/";
  expires: Date;
}

export interface MutableCookieStore {
  set(options: SessionCookieSpec): unknown;
}

const BASE_COOKIE_OPTIONS = {
  httpOnly: true as const,
  secure: true as const,
  sameSite: "lax" as const,
  path: "/" as const,
};

function toExpiryDate(expiresAt: string | Date): Date {
  const date = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid token expiry timestamp");
  }
  return date;
}

export function buildAccessTokenCookie(token: string, expiresAt: string | Date): SessionCookieSpec {
  return {
    ...BASE_COOKIE_OPTIONS,
    name: ACCESS_TOKEN_COOKIE,
    value: token,
    expires: toExpiryDate(expiresAt),
  };
}

export function buildRefreshTokenCookie(
  token: string,
  expiresAt: string | Date,
): SessionCookieSpec {
  return {
    ...BASE_COOKIE_OPTIONS,
    name: REFRESH_TOKEN_COOKIE,
    value: token,
    expires: toExpiryDate(expiresAt),
  };
}

export function buildClearedCookie(name: string): SessionCookieSpec {
  return {
    ...BASE_COOKIE_OPTIONS,
    name,
    value: "",
    expires: new Date(0),
  };
}

export function setSessionCookies(store: MutableCookieStore, tokens: SessionTokens): void {
  store.set(buildAccessTokenCookie(tokens.accessToken, tokens.expiresAt));
  store.set(buildRefreshTokenCookie(tokens.refreshToken, tokens.refreshTokenExpiresAt));
}

export function clearSessionCookies(store: MutableCookieStore): void {
  store.set(buildClearedCookie(ACCESS_TOKEN_COOKIE));
  store.set(buildClearedCookie(REFRESH_TOKEN_COOKIE));
}
