import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { WorkflowNode } from "@/lib/workflow-types";
import { StepSettingsPanel } from "./StepSettingsPanel";
import { isEditableFocusTarget } from "./WorkflowCanvasView";

afterEach(cleanup);

function makeNode(overrides: Partial<WorkflowNode>): WorkflowNode {
  return {
    id: "n1",
    type: "manualTrigger",
    name: "Start",
    parameters: {},
    position: { x: 0, y: 0 },
    ...overrides,
  };
}

describe("StepSettingsPanel", () => {
  it("renders Manual trigger and Webhook trigger info text", () => {
    const manual = makeNode({ type: "manualTrigger", name: "Start" });
    const { rerender } = render(
      <StepSettingsPanel
        node={manual}
        allNodes={[manual]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(screen.getByText("Runs when you press Run. No settings needed.")).toBeTruthy();

    const webhook = makeNode({ id: "w1", type: "webhookTrigger", name: "Webhook" });
    rerender(
      <StepSettingsPanel
        node={webhook}
        allNodes={[webhook]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/Runs when another app sends data to this workflow's web address/),
    ).toBeTruthy();
  });

  it("supports adding and removing value rows on Set nodes", () => {
    const onUpdateParameters = vi.fn();
    const setNode = makeNode({
      id: "s1",
      type: "set",
      name: "Set",
      parameters: { values: {}, keepInput: true },
    });

    render(
      <StepSettingsPanel
        node={setNode}
        allNodes={[setNode]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={onUpdateParameters}
      />,
    );

    expect(screen.getByText("Add at least one value")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+ Add value" }));

    fireEvent.change(screen.getByLabelText("Value 1 key"), { target: { value: "score" } });
    fireEvent.change(screen.getByLabelText("Value 1 type"), { target: { value: "number" } });
    fireEvent.change(screen.getByLabelText("Value 1 value"), { target: { value: "80" } });

    expect(onUpdateParameters).toHaveBeenLastCalledWith("s1", {
      values: { score: 80 },
      keepInput: true,
    });

    fireEvent.click(screen.getByRole("button", { name: "Remove value 1" }));
    expect(onUpdateParameters).toHaveBeenLastCalledWith("s1", {
      values: {},
      keepInput: true,
    });
  });

  it("hides Value inputs for If when operator is exists", () => {
    const onUpdateParameters = vi.fn();
    const ifNode = makeNode({
      id: "i1",
      type: "if",
      name: "If",
      parameters: { path: "score", operator: "equals", value: "10" },
    });

    render(
      <StepSettingsPanel
        node={ifNode}
        allNodes={[ifNode]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={onUpdateParameters}
      />,
    );

    expect(screen.getByLabelText("Value")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Condition"), { target: { value: "exists" } });
    expect(screen.queryByLabelText("Value")).toBeNull();
    expect(onUpdateParameters).toHaveBeenLastCalledWith("i1", {
      path: "score",
      operator: "exists",
    });
  });

  it("shows HTTP Body textarea only for POST, PUT, and PATCH", () => {
    const onUpdateParameters = vi.fn();
    const httpNode = makeNode({
      id: "h1",
      type: "httpRequest",
      name: "HTTP request",
      parameters: { method: "GET", url: "https://example.com" },
    });

    render(
      <StepSettingsPanel
        node={httpNode}
        allNodes={[httpNode]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={onUpdateParameters}
      />,
    );

    expect(screen.queryByLabelText("Body (JSON)")).toBeNull();
    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "POST" } });
    expect(screen.getByLabelText("Body (JSON)")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "DELETE" } });
    expect(screen.queryByLabelText("Body (JSON)")).toBeNull();
  });

  it("does not commit an invalid or duplicate step name", () => {
    const onRename = vi.fn();
    const n1 = makeNode({ id: "n1", name: "Start" });
    const n2 = makeNode({ id: "n2", type: "set", name: "Set" });

    render(
      <StepSettingsPanel
        node={n2}
        allNodes={[n1, n2]}
        editable={true}
        onClose={vi.fn()}
        onRename={onRename}
        onUpdateParameters={vi.fn()}
      />,
    );

    const nameInput = screen.getByLabelText("Name");
    fireEvent.change(nameInput, { target: { value: "start" } });
    fireEvent.blur(nameInput);

    expect(screen.getByText("Another step already uses this name")).toBeTruthy();
    expect(onRename).not.toHaveBeenCalled();

    fireEvent.change(nameInput, { target: { value: "High" } });
    fireEvent.keyDown(nameInput, { key: "Enter" });
    expect(onRename).toHaveBeenCalledWith("n2", "High");
  });

  it("disables all inputs and hides add/remove buttons when read-only", () => {
    const setNode = makeNode({
      id: "s1",
      type: "set",
      name: "Set",
      parameters: { values: { a: "1" }, keepInput: true },
    });

    render(
      <StepSettingsPanel
        node={setNode}
        allNodes={[setNode]}
        editable={false}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );

    expect((screen.getByLabelText("Name") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Value 1 key") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "+ Add value" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Remove value 1" })).toBeNull();
  });

  it("keeps last valid Set number value and reports form error on invalid number or duplicate key", () => {
    const onUpdateParameters = vi.fn();
    const onFormErrorChange = vi.fn();
    const setNode = makeNode({
      id: "s1",
      type: "set",
      name: "Set",
      parameters: { values: { score: 80 }, keepInput: true },
    });

    render(
      <StepSettingsPanel
        node={setNode}
        allNodes={[setNode]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={onUpdateParameters}
        onFormErrorChange={onFormErrorChange}
      />,
    );

    // Type invalid number "abc" -> keeps previous 80 in parameters and reports "Enter a number"
    fireEvent.change(screen.getByLabelText("Value 1 value"), { target: { value: "abc" } });
    expect(onUpdateParameters).toHaveBeenLastCalledWith("s1", {
      values: { score: 80 },
      keepInput: true,
    });
    expect(onFormErrorChange).toHaveBeenLastCalledWith("s1", "Enter a number");

    // Fix back to 90 -> clears error
    fireEvent.change(screen.getByLabelText("Value 1 value"), { target: { value: "90" } });
    expect(onUpdateParameters).toHaveBeenLastCalledWith("s1", {
      values: { score: 90 },
      keepInput: true,
    });
    expect(onFormErrorChange).toHaveBeenLastCalledWith("s1", null);

    // Add duplicate key "score" -> reports "Duplicate key" and preserves first row's value (90)
    fireEvent.click(screen.getByRole("button", { name: "+ Add value" }));
    fireEvent.change(screen.getByLabelText("Value 2 key"), { target: { value: "score" } });
    fireEvent.change(screen.getByLabelText("Value 2 value"), { target: { value: "other" } });
    expect(onUpdateParameters).toHaveBeenLastCalledWith("s1", {
      values: { score: 90 },
      keepInput: true,
    });
    expect(onFormErrorChange).toHaveBeenLastCalledWith("s1", "Duplicate key");
  });

  it("keeps last valid HTTP body and timeoutMs (never -1) and reports form errors", () => {
    const onUpdateParameters = vi.fn();
    const onFormErrorChange = vi.fn();
    const httpNode = makeNode({
      id: "h1",
      type: "httpRequest",
      name: "HTTP request",
      parameters: {
        method: "POST",
        url: "https://example.com",
        body: { ok: true },
        timeoutMs: 12_000,
        followRedirects: true,
      },
    });

    render(
      <StepSettingsPanel
        node={httpNode}
        allNodes={[httpNode]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={onUpdateParameters}
        onFormErrorChange={onFormErrorChange}
      />,
    );

    // Invalid JSON body -> keeps { ok: true } and reports "Enter valid JSON"
    fireEvent.change(screen.getByLabelText("Body (JSON)"), { target: { value: "{bad" } });
    expect(onUpdateParameters).toHaveBeenLastCalledWith("h1", {
      method: "POST",
      url: "https://example.com",
      body: { ok: true },
      timeoutMs: 12_000,
      followRedirects: true,
    });
    expect(onFormErrorChange).toHaveBeenLastCalledWith("h1", "Enter valid JSON");

    // Restore valid JSON body, then enter invalid timeout "99" -> keeps 12000 (never -1)
    fireEvent.change(screen.getByLabelText("Body (JSON)"), { target: { value: '{"ok": true}' } });
    fireEvent.change(screen.getByLabelText("Timeout (seconds)"), { target: { value: "99" } });
    expect(onUpdateParameters).toHaveBeenLastCalledWith("h1", {
      method: "POST",
      url: "https://example.com",
      body: { ok: true },
      timeoutMs: 12_000,
      followRedirects: true,
    });
    expect(onFormErrorChange).toHaveBeenLastCalledWith("h1", "Enter a whole number from 1 to 30");
  });

  it("treats buttons inside Step settings and Run results panels as non-canvas targets for Backspace/Delete", () => {
    const setNode = makeNode({
      id: "s1",
      type: "set",
      name: "Set",
      parameters: { values: {}, keepInput: true },
    });
    render(
      <StepSettingsPanel
        node={setNode}
        allNodes={[setNode]}
        editable={true}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );

    const addValueButton = screen.getByRole("button", { name: "+ Add value" });
    expect(isEditableFocusTarget(addValueButton)).toBe(true);
  });
});
