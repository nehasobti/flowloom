import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { ExpressionInput } from "./ExpressionSuggestions";

const SOURCES: SuggestionSources = {
  functions: [
    {
      name: "replace",
      signature: "replace(text: string, search: string, replacement: string) -> string",
      description: "Replaces text.",
      example: "replace('a', 'a', 'b')",
      params: [
        { name: "text", type: "string", optional: false, variadic: false },
        { name: "search", type: "string", optional: false, variadic: false },
        { name: "replacement", type: "string", optional: false, variadic: false },
      ],
    },
  ],
  stepNames: ["Start"],
  sampleInput: { city: "Paris" },
  sampleOutputsByName: null,
};

function ExpandableHarness({
  initial = "",
  editable = true,
  multiline = false,
  onOuterEscape,
  onChangeSpy,
}: {
  initial?: string;
  editable?: boolean;
  multiline?: boolean;
  onOuterEscape?: () => void;
  onChangeSpy?: (next: string) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          onOuterEscape?.();
        }
      }}
    >
      <ExpressionInput
        aria-label="Small field"
        value={value}
        disabled={!editable}
        multiline={multiline}
        sources={SOURCES}
        expandDialog={{ title: "Greeting — Format" }}
        onChange={(next) => {
          onChangeSpy?.(next);
          setValue(next);
        }}
      />
    </div>
  );
}

afterEach(cleanup);

describe("ExpressionEditorDialog", () => {
  it("opens with cursor position from small box, traps Tab focus, follows Escape order without closing outer panel, and restores cursor on close", () => {
    const onOuterEscape = vi.fn();
    render(
      <ExpandableHarness initial="{{ replace($json.city, ) }}" onOuterEscape={onOuterEscape} />,
    );

    const smallInput = screen.getByRole("combobox", { name: "Small field" }) as HTMLInputElement;
    fireEvent.focus(smallInput);
    const cursorPos = "{{ replace($json.city, ".length;
    smallInput.setSelectionRange(cursorPos, cursorPos);
    fireEvent.click(smallInput);

    // Open larger editor
    fireEvent.click(screen.getByRole("button", { name: "Open larger editor" }));
    const dialog = screen.getByRole("dialog", { name: "Greeting — Format" });
    const textarea = screen.getByRole("combobox", {
      name: "Greeting — Format",
    }) as HTMLTextAreaElement;
    expect(document.activeElement).toBe(textarea);
    expect(textarea.selectionStart).toBe(cursorPos);

    // Trigger both function help line and suggestion listbox
    fireEvent.focus(textarea);
    fireEvent.click(textarea);
    expect(screen.getByRole("listbox", { name: "Expression suggestions" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("search: string");

    // 1st Escape closes suggestion list only
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("search: string");
    expect(screen.getByRole("dialog")).toBeTruthy();

    // 2nd Escape closes help line only
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("dialog")).toBeTruthy();

    // Tab focus trap cycles between textarea and Done button
    const doneBtn = screen.getByRole("button", { name: "Done" });
    doneBtn.focus();
    fireEvent.keyDown(dialog, { key: "Tab" });
    expect(document.activeElement).toBe(textarea);

    // Move cursor to position 0 (outside {{ }}) before closing via 3rd Escape
    textarea.setSelectionRange(0, 0);
    fireEvent.click(textarea);
    fireEvent.keyDown(textarea, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOuterEscape).not.toHaveBeenCalled();

    // Focus and cursor restored to small box
    expect(document.activeElement).toBe(smallInput);
    expect(smallInput.selectionStart).toBe(0);
  });

  it("enforces one-line rule (Enter blocked, pasted line breaks become spaces) for single-line settings", () => {
    render(<ExpandableHarness initial="Hello" multiline={false} />);
    fireEvent.click(screen.getByRole("button", { name: "Open larger editor" }));
    const textarea = screen.getByRole("combobox", {
      name: "Greeting — Format",
    }) as HTMLTextAreaElement;

    const enterEvent = new KeyboardEvent("keydown", {
      key: "Enter",
      bubbles: true,
      cancelable: true,
    });
    textarea.dispatchEvent(enterEvent);
    expect(enterEvent.defaultPrevented).toBe(true);

    // Pasting multi-line text turns line breaks into spaces
    textarea.setSelectionRange(5, 5);
    fireEvent.paste(textarea, {
      clipboardData: {
        getData: () => "\nworld\r\nagain",
      },
    });
    expect(textarea.value).toBe("Hello world again");
  });

  it("allows viewers to open the dialog to read but keeps it read-only", () => {
    render(<ExpandableHarness initial="{{ $json.city }}" editable={false} />);
    const expandBtn = screen.getByRole("button", { name: "Open larger editor" });
    expect((expandBtn as HTMLButtonElement).disabled).toBe(false);

    fireEvent.click(expandBtn);
    const textarea = screen.getByRole("combobox", {
      name: "Greeting — Format",
    }) as HTMLTextAreaElement;
    expect(textarea.readOnly).toBe(true);
    expect(textarea.value).toBe("{{ $json.city }}");

    fireEvent.change(textarea, { target: { value: "tampered" } });
    expect(textarea.value).toBe("{{ $json.city }}");
  });

  it("closing the dialog calls onChange no extra time and keeps small box untouched while open", () => {
    const onChangeSpy = vi.fn();
    render(<ExpandableHarness initial="Hey you" onChangeSpy={onChangeSpy} />);

    const smallInput = screen.getByRole("combobox", { name: "Small field" }) as HTMLInputElement;
    fireEvent.click(screen.getByRole("button", { name: "Open larger editor" }));
    const textarea = screen.getByRole("combobox", {
      name: "Greeting — Format",
    }) as HTMLTextAreaElement;

    // Editing in the dialog calls onChange once, while small box stays at snapshot
    fireEvent.change(textarea, { target: { value: "Hey you there" } });
    expect(onChangeSpy).toHaveBeenCalledTimes(1);
    expect(onChangeSpy).toHaveBeenLastCalledWith("Hey you there");
    expect(smallInput.value).toBe("Hey you");

    // Simulate browser execCommand firing an input event during close sync
    const origExec = document.execCommand;
    document.execCommand = vi.fn((_cmd: string, _ui?: boolean, insertText?: string) => {
      const start = smallInput.selectionStart ?? 0;
      const end = smallInput.selectionEnd ?? start;
      const next = `${smallInput.value.slice(0, start)}${insertText ?? ""}${smallInput.value.slice(end)}`;
      fireEvent.change(smallInput, { target: { value: next } });
      return true;
    }) as typeof document.execCommand;

    try {
      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(onChangeSpy).toHaveBeenCalledTimes(1);
      expect(smallInput.value).toBe("Hey you there");
    } finally {
      document.execCommand = origExec;
    }
  });

  it("Escape on Done closes only the dialog without triggering window Escape listeners and restores focus", () => {
    const onWindowEscape = vi.fn();
    const windowHandler = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onWindowEscape();
      }
    };
    window.addEventListener("keydown", windowHandler);

    try {
      render(<ExpandableHarness initial="Hello" />);
      const smallInput = screen.getByRole("combobox", { name: "Small field" }) as HTMLInputElement;
      fireEvent.click(screen.getByRole("button", { name: "Open larger editor" }));

      const doneBtn = screen.getByRole("button", { name: "Done" });
      doneBtn.focus();
      expect(document.activeElement).toBe(doneBtn);

      fireEvent.keyDown(doneBtn, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(onWindowEscape).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(smallInput);
    } finally {
      window.removeEventListener("keydown", windowHandler);
    }
  });

  it("does not touch the small box or call onChange when opened and closed without typing", () => {
    const onChangeSpy = vi.fn();
    const origExec = document.execCommand;
    const execSpy = vi.fn(() => true);
    document.execCommand = execSpy as unknown as typeof document.execCommand;

    try {
      render(<ExpandableHarness initial="Unchanged" onChangeSpy={onChangeSpy} />);
      const smallInput = screen.getByRole("combobox", { name: "Small field" }) as HTMLInputElement;

      fireEvent.click(screen.getByRole("button", { name: "Open larger editor" }));
      expect(screen.getByRole("dialog")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(onChangeSpy).not.toHaveBeenCalled();
      expect(execSpy).not.toHaveBeenCalled();
      expect(smallInput.value).toBe("Unchanged");
    } finally {
      document.execCommand = origExec;
    }
  });
});
