import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorAction } from "@/lib/canvas/command-registry";
import { ShortcutsDialog } from "./ShortcutsDialog";

afterEach(cleanup);

const ACTIONS: EditorAction[] = [
  {
    id: "undo",
    title: "Undo",
    group: "Edit",
    shortcut: { combos: [{ key: "z", mod: true, displayKeys: ["Mod", "Z"] }] },
    enabled: () => true,
    run: vi.fn(),
  },
  {
    id: "theme-dark",
    title: "Theme: Dark",
    group: "View",
    enabled: () => true,
    run: vi.fn(),
  },
  {
    id: "show-shortcuts",
    title: "Show shortcuts",
    group: "Help",
    shortcut: { combos: [{ key: "?", matchTypedChar: true, displayKeys: ["?"] }] },
    enabled: () => true,
    run: vi.fn(),
  },
];

describe("ShortcutsDialog", () => {
  it("lists only actions that have shortcuts with kbd elements and closes on Escape", () => {
    const onClose = vi.fn();
    render(<ShortcutsDialog open={true} actions={ACTIONS} isMac={false} onClose={onClose} />);

    const dialog = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(dialog).toBeTruthy();
    expect(screen.getByText("Undo")).toBeTruthy();
    expect(screen.getByText("Show shortcuts")).toBeTruthy();
    expect(screen.queryByText("Theme: Dark")).toBeNull();

    const kbds = dialog.querySelectorAll("kbd");
    expect(Array.from(kbds).map((el) => el.textContent)).toEqual(["Ctrl", "Z", "?"]);

    // Clicking text inside keeps focus in the dialog and Escape still closes it
    const undoText = screen.getByText("Undo");
    fireEvent.mouseDown(undoText);
    fireEvent.click(undoText);
    expect(dialog.contains(document.activeElement)).toBe(true);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
