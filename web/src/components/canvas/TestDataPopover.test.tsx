import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TestDataPopover, getTestDataStorageKey } from "./TestDataPopover";

beforeEach(() => {
  window.sessionStorage.clear();
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
});

describe("TestDataPopover", () => {
  it("validates JSON syntax, requires a JSON object, and enforces 256 KiB limit", () => {
    const onRun = vi.fn();
    render(
      <TestDataPopover
        workflowId="wf-1"
        open={true}
        submitting={false}
        serverError={null}
        onClose={vi.fn()}
        onRun={onRun}
      />,
    );

    const textarea = screen.getByLabelText("Test data JSON") as HTMLTextAreaElement;
    expect(JSON.parse(textarea.value)).toEqual({ name: "Dana", amount: 250 });

    // Invalid JSON
    fireEvent.change(textarea, { target: { value: "{bad json" } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("alert").textContent).toContain("Invalid JSON");
    expect(onRun).not.toHaveBeenCalled();

    // Array instead of object
    fireEvent.change(textarea, { target: { value: "[1, 2, 3]" } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("alert").textContent).toContain("JSON object");
    expect(onRun).not.toHaveBeenCalled();

    // Oversized (> 256 KiB)
    const huge = JSON.stringify({ data: "a".repeat(260 * 1024) });
    fireEvent.change(textarea, { target: { value: huge } });
    fireEvent.click(screen.getByRole("button", { name: "Run" }));
    expect(screen.getByRole("alert").textContent).toContain("256 KiB");
    expect(onRun).not.toHaveBeenCalled();
  });

  it("submits with Ctrl+Enter and remembers the last payload per workflow in sessionStorage", () => {
    const onRun = vi.fn();
    const { unmount } = render(
      <TestDataPopover
        workflowId="wf-remember"
        open={true}
        submitting={false}
        serverError={null}
        onClose={vi.fn()}
        onRun={onRun}
      />,
    );

    const textarea = screen.getByLabelText("Test data JSON") as HTMLTextAreaElement;
    const custom = '{"name": "Alex", "amount": 50}';
    fireEvent.change(textarea, { target: { value: custom } });
    fireEvent.keyDown(textarea, { key: "Enter", ctrlKey: true });

    expect(onRun).toHaveBeenCalledWith({ name: "Alex", amount: 50 });
    expect(window.sessionStorage.getItem(getTestDataStorageKey("wf-remember"))).toBe(custom);

    unmount();

    render(
      <TestDataPopover
        workflowId="wf-remember"
        open={true}
        submitting={false}
        serverError={null}
        onClose={vi.fn()}
        onRun={vi.fn()}
      />,
    );
    const reloaded = screen.getByLabelText("Test data JSON") as HTMLTextAreaElement;
    expect(reloaded.value).toBe(custom);
  });
});
