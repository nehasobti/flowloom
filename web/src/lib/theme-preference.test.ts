import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  getClientThemePreference,
  setThemePreference,
  subscribeThemePreference,
} from "./theme-preference";
import { THEME_STORAGE_KEY } from "./theme-script";

describe("theme-preference", () => {
  beforeEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.theme;
    document.documentElement.style.colorScheme = "";
  });

  it("defaults to system and ignores invalid stored values", () => {
    expect(getClientThemePreference()).toBe("system");
    window.localStorage.setItem(THEME_STORAGE_KEY, "invalid");
    expect(getClientThemePreference()).toBe("system");
  });

  it("persists preference, applies document theme, and notifies subscribers", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeThemePreference(listener);

    setThemePreference("dark");
    expect(getClientThemePreference()).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.style.colorScheme).toBe("dark");
    expect(listener).toHaveBeenCalledTimes(1);

    setThemePreference("light");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(listener).toHaveBeenCalledTimes(2);

    unsubscribe();
    setThemePreference("system");
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
