const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/;
const DEFAULT_LEEWAY_SECONDS = 60;

export function readJwtExp(token: string): number | null {
  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }
  const payload = parts[1];
  if (!payload || !BASE64URL_PATTERN.test(payload)) {
    return null;
  }
  try {
    const decoded = Buffer.from(payload, "base64url").toString("utf8");
    const parsed: unknown = JSON.parse(decoded);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const exp = (parsed as { exp?: unknown }).exp;
    if (typeof exp !== "number" || !Number.isFinite(exp)) {
      return null;
    }
    return exp;
  } catch {
    return null;
  }
}

export function isAccessTokenExpiringSoon(
  token: string | undefined,
  nowMs: number = Date.now(),
  leewaySeconds: number = DEFAULT_LEEWAY_SECONDS,
): boolean {
  if (!token) {
    return true;
  }
  const exp = readJwtExp(token);
  if (exp === null) {
    return true;
  }
  return exp * 1000 <= nowMs + leewaySeconds * 1000;
}
