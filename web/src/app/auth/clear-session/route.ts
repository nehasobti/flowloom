import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookies } from "@/lib/server/session-cookies";

export function GET(request: NextRequest) {
  const response = NextResponse.redirect(new URL("/login", request.url));
  clearSessionCookies(response.cookies);
  return response;
}
