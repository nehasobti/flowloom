import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { EditorAction, EditorActionContext } from "@/lib/canvas/command-registry";
import { CommandPalette } from "./CommandPalette";

afterEach(cleanup);

const DUMMY_CTX = {} as EditorActionContext;

function makeActions() {
  const runFirst = vi.fn();
  const runDisabled = vi.fn();
  const runThird = vi.fn();
  const actions: EditorAction[] = [
    {
      id: "first",
      title: "Add HTTP request",
      group: "Add step",
      enabled: () => true,
      run: runFirst,
    },
    {
      id: "disabled",
      title: "Undo",
      group: "Edit",
      shortcut: { combos: [{ key: "z", mod: true, displayKeys: ["Mod", "Z"] }] },
      enabled: () => false,
      run: runDisabled,
    },
    {
      id: "third",
      title: "Theme: Dark",
      group: "View",
      enabled: () => true,
      run: runThird,
    },
  ];
  return { actions, runFirst, runDisabled, runThird };
}

describe("CommandPalette", () => {
  it("filters actions, skips disabled rows with arrow keys, runs on Enter, and shows empty state", () => {
    const { actions, runThird, runDisabled } = makeActions();
    const onClose = vi.fn();
    const scrollIntoViewSpy = vi.fn();
    HTMLElement.prototype.scrollIntoView = scrollIntoViewSpy;

    render(
      <CommandPalette
        open={true}
        actions={actions}
        context={DUMMY_CTX}
        isMac={false}
        onClose={onClose}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Search commands" });
    expect(document.activeElement).toBe(input);

    // Disabled row has aria-disabled="true"
    const disabledOpt = screen.getByRole("option", { name: /Undo/ });
    expect(disabledOpt.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(disabledOpt);
    expect(runDisabled).not.toHaveBeenCalled();

    // ArrowDown skips the disabled Undo row and highlights Theme: Dark
    fireEvent.keyDown(input, { key: "ArrowDown" });
    expect(scrollIntoViewSpy).toHaveBeenCalledWith({ block: "nearest" });
    expect(screen.getByRole("option", { name: /Theme: Dark/ }).getAttribute("aria-selected")).toBe(
      "true",
    );

    // Enter runs Theme: Dark and closes palette
    fireEvent.keyDown(input, { key: "Enter" });
    expect(runThird).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });

    // Filtering with no matches shows "No matching actions"
    fireEvent.change(input, { target: { value: "zzzz-no-match" } });
    expect(screen.getByText("No matching actions")).toBeTruthy();
  });

  it("closes and requests focus restore on Escape, even after clicking a heading or disabled row", () => {
    const { actions } = makeActions();
    const onClose = vi.fn();
    render(
      <CommandPalette
        open={true}
        actions={actions}
        context={DUMMY_CTX}
        isMac={false}
        onClose={onClose}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Search commands" });
    const heading = screen.getByText("Edit");
    fireEvent.mouseDown(heading);
    fireEvent.click(heading);
    expect(document.activeElement).toBe(input);

    const disabledOpt = screen.getByRole("option", { name: /Undo/ });
    fireEvent.mouseDown(disabledOpt);
    fireEvent.click(disabledOpt);
    expect(document.activeElement).toBe(input);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });
  });

  it("orders groups by best match when searching so prefix matches come before contains matches", () => {
    const actions: EditorAction[] = [
      {
        id: "open-step:big-deal",
        title: "Open Big deal?",
        group: "Go to step",
        enabled: () => true,
        run: vi.fn(),
      },
      {
        id: "delete-selected",
        title: "Delete selected",
        group: "Edit",
        enabled: () => true,
        run: vi.fn(),
      },
    ];
    render(
      <CommandPalette
        open={true}
        actions={actions}
        context={DUMMY_CTX}
        isMac={false}
        onClose={vi.fn()}
      />,
    );

    const input = screen.getByRole("combobox", { name: "Search commands" });
    fireEvent.change(input, { target: { value: "de" } });

    const options = screen.getAllByRole("option");
    expect(options.map((o) => o.textContent)).toEqual(["Delete selected", "Open Big deal?"]);
    expect(options[0]!.getAttribute("aria-selected")).toBe("true");
  });

  it("stops mouseDown from reaching document outside-click listeners behind the palette", () => {
    const { actions } = makeActions();
    const outsideMouseDown = vi.fn();
    document.addEventListener("mousedown", outsideMouseDown);
    try {
      const onClose = vi.fn();
      const { container } = render(
        <CommandPalette
          open={true}
          actions={actions}
          context={DUMMY_CTX}
          isMac={false}
          onClose={onClose}
        />,
      );

      fireEvent.mouseDown(screen.getByText("Edit"));
      expect(outsideMouseDown).not.toHaveBeenCalled();

      const backdrop = container.firstElementChild as HTMLElement;
      fireEvent.mouseDown(backdrop);
      expect(outsideMouseDown).not.toHaveBeenCalled();
      expect(onClose).toHaveBeenCalledWith({ restoreFocus: true });
    } finally {
      document.removeEventListener("mousedown", outsideMouseDown);
    }
  });
});
