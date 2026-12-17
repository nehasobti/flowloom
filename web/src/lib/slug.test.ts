import { describe, expect, it } from "vitest";
import { suggestWorkspaceSlug } from "./slug";

describe("suggestWorkspaceSlug", () => {
  it("normalizes spaces, casing, diacritics, and hyphens", () => {
    expect(suggestWorkspaceSlug("Acme Ops")).toBe("acme-ops");
    expect(suggestWorkspaceSlug("  Hello   World  ")).toBe("hello-world");
    expect(suggestWorkspaceSlug("Café Team")).toBe("caf-team");
    expect(suggestWorkspaceSlug("---")).toBe("");
  });

  it("truncates to at most 63 characters without a trailing hyphen", () => {
    const hundredLetters = "a".repeat(100);
    expect(suggestWorkspaceSlug(hundredLetters)).toBe("a".repeat(63));

    const boundaryWithHyphen = `${"a".repeat(62)} bb`;
    const slug = suggestWorkspaceSlug(boundaryWithHyphen);
    expect(slug.length).toBeLessThanOrEqual(63);
    expect(slug.endsWith("-")).toBe(false);
    expect(slug).toBe("a".repeat(62));
  });
});
