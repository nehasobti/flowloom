const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const SCHEME_PREFIX_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

export function sanitizeRedirectTarget(target: string | null | undefined): string {
  if (!target) {
    return "/";
  }
  if (!target.startsWith("/") || target.startsWith("//") || target.startsWith("/\\")) {
    return "/";
  }
  if (target.includes("\\") || CONTROL_CHAR_PATTERN.test(target)) {
    return "/";
  }
  if (SCHEME_PREFIX_PATTERN.test(target) || target.includes("://")) {
    return "/";
  }
  try {
    const parsed = new URL(target, "http://flowloom.invalid");
    if (parsed.origin !== "http://flowloom.invalid" || !parsed.pathname.startsWith("/")) {
      return "/";
    }
  } catch {
    return "/";
  }
  return target;
}

export function buildLoginRedirect(next?: string | null): string {
  if (!next) {
    return "/login";
  }
  const safeNext = sanitizeRedirectTarget(next);
  if (safeNext === "/") {
    return "/login";
  }
  return `/login?next=${encodeURIComponent(safeNext)}`;
}
