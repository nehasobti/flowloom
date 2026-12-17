import { NextRequest, NextResponse } from "next/server";
import { resolveProxySession } from "@/lib/server/proxy-session";
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  clearSessionCookies,
  setSessionCookies,
} from "@/lib/server/session-cookies";

const AUTH_ROUTES = new Set(["/login", "/signup"]);
const PUBLIC_ROUTES = new Set(["/design-system", "/auth/clear-session", "/invite"]);

function buildCspHeader(nonce: string): string {
  const isDev = process.env.NODE_ENV === "development";
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export async function proxy(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const cspHeader = buildCspHeader(nonce);
  const pathname = request.nextUrl.pathname;

  const session = await resolveProxySession({
    accessToken: request.cookies.get(ACCESS_TOKEN_COOKIE)?.value,
    refreshToken: request.cookies.get(REFRESH_TOKEN_COOKIE)?.value,
  });

  const isPublic = PUBLIC_ROUTES.has(pathname);
  const isAuthPage = AUTH_ROUTES.has(pathname);

  if (request.method === "GET") {
    if (isAuthPage && session.hasSession) {
      const response = NextResponse.redirect(new URL("/", request.url));
      if (session.action === "set") {
        setSessionCookies(response.cookies, session.tokens);
      }
      response.headers.set("Content-Security-Policy", cspHeader);
      return response;
    }

    if (!isPublic && !isAuthPage && !session.hasSession) {
      const loginUrl = new URL("/login", request.url);
      const nextTarget = `${pathname}${request.nextUrl.search}`;
      loginUrl.searchParams.set("next", nextTarget);
      const response = NextResponse.redirect(loginUrl);
      if (session.action === "clear") {
        clearSessionCookies(response.cookies);
      }
      response.headers.set("Content-Security-Policy", cspHeader);
      return response;
    }
  }

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", cspHeader);

  if (session.action === "set") {
    request.cookies.set(ACCESS_TOKEN_COOKIE, session.tokens.accessToken);
    request.cookies.set(REFRESH_TOKEN_COOKIE, session.tokens.refreshToken);
    requestHeaders.set("cookie", request.cookies.toString());
  } else if (session.action === "clear") {
    request.cookies.delete(ACCESS_TOKEN_COOKIE);
    request.cookies.delete(REFRESH_TOKEN_COOKIE);
    requestHeaders.set("cookie", request.cookies.toString());
  }

  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  });
  response.headers.set("Content-Security-Policy", cspHeader);

  if (session.action === "set") {
    setSessionCookies(response.cookies, session.tokens);
  } else if (session.action === "clear") {
    clearSessionCookies(response.cookies);
  }

  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!api|_next/static|_next/image|favicon.ico|icon.svg).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
