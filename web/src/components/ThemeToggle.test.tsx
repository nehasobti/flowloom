import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY } from "@/lib/theme-script";
import { ThemeToggle } from "./ThemeToggle";

function mockMatchMedia(prefersDark: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: prefersDark,
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  });
}

beforeEach(() => {
  window.localStorage.clear();
  delete document.documentElement.dataset.theme;
  mockMatchMedia(false);
});

afterEach(cleanup);

describe("ThemeToggle", () => {
  it("switches between dark, light, and system and stores the choice in localStorage", async () => {
    const user = userEvent.setup();
    render(<ThemeToggle />);

    const darkRadio = screen.getByRole("radio", { name: "Dark" });
    const lightRadio = screen.getByRole("radio", { name: "Light" });
    const systemRadio = screen.getByRole("radio", { name: "System" });

    expect(systemRadio.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("light");

    await user.click(darkRadio);
    expect(darkRadio.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("dark");

    await user.click(lightRadio);
    expect(lightRadio.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");

    mockMatchMedia(true);
    await user.click(systemRadio);
    expect(systemRadio.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("system");
  });

  it("reflects a previously stored dark theme on render", () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    render(<ThemeToggle />);

    const darkRadio = screen.getByRole("radio", { name: "Dark" });
    expect(darkRadio.getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });
});
