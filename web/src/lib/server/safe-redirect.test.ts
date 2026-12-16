import { describe, expect, it } from "vitest";
import { sanitizeRedirectTarget } from "./safe-redirect";

describe("sanitizeRedirectTarget", () => {
  it("allows relative paths starting with a single slash", () => {
    expect(sanitizeRedirectTarget("/")).toBe("/");
    expect(sanitizeRedirectTarget("/workspaces")).toBe("/workspaces");
    expect(sanitizeRedirectTarget("/workspaces/123?tab=members#top")).toBe(
      "/workspaces/123?tab=members#top",
    );
  });

  it("rejects protocol-relative, backslash, scheme, empty, and null values", () => {
    expect(sanitizeRedirectTarget("//evil.com")).toBe("/");
    expect(sanitizeRedirectTarget("/\\evil.com")).toBe("/");
    expect(sanitizeRedirectTarget("/foo\\bar")).toBe("/");
    expect(sanitizeRedirectTarget("https://evil.com")).toBe("/");
    expect(sanitizeRedirectTarget("http://evil.com/path")).toBe("/");
    expect(sanitizeRedirectTarget("javascript:alert(1)")).toBe("/");
    expect(sanitizeRedirectTarget("/https://evil.com")).toBe("/");
    expect(sanitizeRedirectTarget("/\n/evil")).toBe("/");
    expect(sanitizeRedirectTarget("")).toBe("/");
    expect(sanitizeRedirectTarget(null)).toBe("/");
    expect(sanitizeRedirectTarget(undefined)).toBe("/");
  });
});
