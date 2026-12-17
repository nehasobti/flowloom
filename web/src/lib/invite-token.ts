export const INVITE_STORAGE_KEY = "flowloom-invite";

const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isValidInviteToken(value: string | null | undefined): value is string {
  return typeof value === "string" && OPAQUE_TOKEN_PATTERN.test(value);
}

export function extractInviteTokenFromHash(hash: string): string | null {
  const raw = hash.startsWith("#") ? hash.slice(1) : hash;
  return isValidInviteToken(raw) ? raw : null;
}
