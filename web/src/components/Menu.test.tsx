import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Menu } from "./Menu";

afterEach(cleanup);

describe("Menu", () => {
  it("opens with Enter, moves focus with arrow keys, closes with Escape returning focus, and closes on outside click", async () => {
    const user = userEvent.setup();
    render(
      <div>
        <button type="button">Outside</button>
        <Menu label="Workspaces">
          <button type="button" role="menuitem" tabIndex={-1}>
            Acme Ops
          </button>
          <button type="button" role="menuitem" tabIndex={-1}>
            Create workspace
          </button>
        </Menu>
      </div>,
    );

    const trigger = screen.getByRole("button", { name: "Workspaces" });
    expect(trigger.getAttribute("aria-haspopup")).toBe("menu");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");

    trigger.focus();
    await user.keyboard("{Enter}");

    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const firstItem = screen.getByRole("menuitem", { name: "Acme Ops" });
    const secondItem = screen.getByRole("menuitem", { name: "Create workspace" });
    expect(document.activeElement).toBe(firstItem);

    await user.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(secondItem);

    await user.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(firstItem);

    await user.keyboard("{Escape}");
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    await user.click(trigger);
    expect(screen.getByRole("menu")).toBeDefined();

    await user.click(screen.getByRole("button", { name: "Outside" }));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("submits a form inside a menu item on mouse click and on keyboard Enter", async () => {
    const user = userEvent.setup();
    const spyAction = vi.fn();

    render(
      <Menu label="Alice">
        <form action={spyAction}>
          <button type="submit" role="menuitem" tabIndex={-1}>
            Log out
          </button>
        </form>
      </Menu>,
    );

    const trigger = screen.getByRole("button", { name: "Alice" });
    await user.click(trigger);
    await user.click(screen.getByRole("menuitem", { name: "Log out" }));

    await waitFor(() => expect(spyAction).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());

    trigger.focus();
    await user.keyboard("{ArrowDown}");
    const logoutItem = screen.getByRole("menuitem", { name: "Log out" });
    expect(document.activeElement).toBe(logoutItem);

    await user.keyboard("{Enter}");
    await waitFor(() => expect(spyAction).toHaveBeenCalledTimes(2));
  });
});
