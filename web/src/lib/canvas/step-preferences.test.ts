import { beforeEach, describe, expect, it } from "vitest";
import {
  FAVOURITES_STORAGE_KEY,
  RECENT_STORAGE_KEY,
  filterKnownStepTypes,
  parseStoredStringList,
  recordRecentStep,
  recordRecentStepType,
  toggleFavouriteStep,
  toggleFavouriteStepType,
} from "@/lib/canvas/step-preferences";

describe("step-preferences", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("toggles favourites on and off", () => {
    expect(toggleFavouriteStepType([], "if")).toEqual(["if"]);
    expect(toggleFavouriteStepType(["if", "set"], "if")).toEqual(["set"]);

    toggleFavouriteStep("if");
    expect(JSON.parse(window.localStorage.getItem(FAVOURITES_STORAGE_KEY) ?? "[]")).toEqual(["if"]);
    toggleFavouriteStep("if");
    expect(JSON.parse(window.localStorage.getItem(FAVOURITES_STORAGE_KEY) ?? "[]")).toEqual([]);
  });

  it("keeps the 5 most recently used step types newest first without duplicates", () => {
    let recent: string[] = [];
    for (const type of ["a", "b", "c", "d", "e", "f"]) {
      recent = recordRecentStepType(recent, type);
    }
    expect(recent).toEqual(["f", "e", "d", "c", "b"]);

    recent = recordRecentStepType(recent, "c");
    expect(recent).toEqual(["c", "f", "e", "d", "b"]);

    recordRecentStep("manualTrigger");
    recordRecentStep("set");
    recordRecentStep("manualTrigger");
    expect(JSON.parse(window.localStorage.getItem(RECENT_STORAGE_KEY) ?? "[]")).toEqual([
      "manualTrigger",
      "set",
    ]);
  });

  it("ignores unknown step names and malformed localStorage JSON", () => {
    const known = new Set(["manualTrigger", "set", "if"]);
    expect(filterKnownStepTypes(["if", "removedNode", "set", "if"], known)).toEqual(["if", "set"]);

    expect(parseStoredStringList(null)).toEqual([]);
    expect(parseStoredStringList("{not-json")).toEqual([]);
    expect(parseStoredStringList('{"a": 1}')).toEqual([]);
    expect(parseStoredStringList('[123, "", "set", "set", null, "if"]')).toEqual(["set", "if"]);
  });
});
