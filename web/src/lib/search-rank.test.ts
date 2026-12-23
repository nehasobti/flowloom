import { describe, expect, it } from "vitest";
import { rankByLabel } from "./search-rank";

describe("rankByLabel", () => {
  const items = [
    { id: 1, label: "Add HTTP request" },
    { id: 2, label: "HTTP status" },
    { id: 3, label: "http client" },
    { id: 4, label: "Run workflow" },
  ];

  it("ranks prefix matches before contains matches, preserving original order within each group, case-insensitively", () => {
    const result = rankByLabel(items, "HtTp", (i) => i.label);
    expect(result.map((i) => i.id)).toEqual([2, 3, 1]);
  });

  it("returns all items in original order for empty or whitespace query", () => {
    expect(rankByLabel(items, "", (i) => i.label).map((i) => i.id)).toEqual([1, 2, 3, 4]);
    expect(rankByLabel(items, "   ", (i) => i.label).map((i) => i.id)).toEqual([1, 2, 3, 4]);
  });

  it("applies the optional limit", () => {
    expect(rankByLabel(items, "http", (i) => i.label, 2).map((i) => i.id)).toEqual([2, 3]);
    expect(rankByLabel(items, "", (i) => i.label, 2).map((i) => i.id)).toEqual([1, 2]);
  });
});
