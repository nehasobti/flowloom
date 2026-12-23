import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WorkflowNode } from "@/lib/workflow-types";
import { StepSettingsPanel } from "./StepSettingsPanel";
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

  it("closes only TestDataPopover on first Escape when StepSettingsPanel is also open and focus is on body, then closes settings on second Escape", () => {
    const onClosePopover = vi.fn();
    const onCloseSettings = vi.fn();
    const node: WorkflowNode = {
      id: "t1",
      type: "manualTrigger",
      name: "Start",
      parameters: {},
      position: { x: 0, y: 0 },
    };

    const { rerender } = render(
      <>
        <StepSettingsPanel
          node={node}
          allNodes={[node]}
          editable={true}
          parameterSchema={null}
          onClose={onCloseSettings}
          onRename={vi.fn()}
          onUpdateParameters={vi.fn()}
        />
        <TestDataPopover
          workflowId="wf-esc"
          open={true}
          submitting={false}
          serverError={null}
          onClose={onClosePopover}
          onRun={vi.fn()}
        />
      </>,
    );

    // Move focus off any text box onto document.body
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    // First Escape closes only TestDataPopover
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClosePopover).toHaveBeenCalledTimes(1);
    expect(onCloseSettings).not.toHaveBeenCalled();

    // Once TestDataPopover is closed, second Escape closes StepSettingsPanel
    rerender(
      <>
        <StepSettingsPanel
          node={node}
          allNodes={[node]}
          editable={true}
          parameterSchema={null}
          onClose={onCloseSettings}
          onRename={vi.fn()}
          onUpdateParameters={vi.fn()}
        />
        <TestDataPopover
          workflowId="wf-esc"
          open={false}
          submitting={false}
          serverError={null}
          onClose={onClosePopover}
          onRun={vi.fn()}
        />
      </>,
    );

    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onCloseSettings).toHaveBeenCalledTimes(1);
  });
});
