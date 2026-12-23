import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CreateWebhookActionResult, ListWebhooksActionResult } from "@/app/w/workflow-actions";
import { parseParameterSchema, type ParameterSchema } from "@/lib/canvas/parameter-schema";
import type { WorkflowNode, WorkflowNodeType } from "@/lib/workflow-types";
import { StepSettingsPanel } from "./StepSettingsPanel";
import { isEditableFocusTarget } from "./WorkflowCanvasView";

function loadSchemas(): Map<WorkflowNodeType, ParameterSchema> {
  const filePath = path.resolve(
    process.cwd(),
    "..",
    "backend",
    "app-api",
    "src",
    "test",
    "resources",
    "node-types.json",
  );
  const raw = JSON.parse(fs.readFileSync(filePath, "utf8")) as {
    nodeTypes: Array<{ type: WorkflowNodeType; parameters: unknown }>;
  };
  const map = new Map<WorkflowNodeType, ParameterSchema>();
  for (const entry of raw.nodeTypes) {
    map.set(entry.type, parseParameterSchema(entry.parameters)!);
  }
  return map;
}

const SCHEMAS = loadSchemas();
const MANUAL_SCHEMA = SCHEMAS.get("manualTrigger")!;
const WEBHOOK_SCHEMA = SCHEMAS.get("webhookTrigger")!;
const SET_SCHEMA = SCHEMAS.get("set")!;
const IF_SCHEMA = SCHEMAS.get("if")!;
const HTTP_SCHEMA = SCHEMAS.get("httpRequest")!;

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
        parameterSchema={MANUAL_SCHEMA}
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
        parameterSchema={WEBHOOK_SCHEMA}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(
      screen.getByText(/Other apps can start this workflow by sending data to its web address/),
    ).toBeTruthy();
    expect(screen.getByText(/Send a POST with a JSON object/)).toBeTruthy();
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
        parameterSchema={SET_SCHEMA}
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
        parameterSchema={IF_SCHEMA}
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
        parameterSchema={HTTP_SCHEMA}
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
        parameterSchema={SET_SCHEMA}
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
        parameterSchema={SET_SCHEMA}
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
        parameterSchema={HTTP_SCHEMA}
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
        parameterSchema={SET_SCHEMA}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );

    const addValueButton = screen.getByRole("button", { name: "+ Add value" });
    expect(isEditableFocusTarget(addValueButton)).toBe(true);
  });

  it("handles webhook states: none -> flush & create -> Copy, exists -> rotate confirm, read-only, and safe errors", async () => {
    const webhook = makeNode({ id: "w1", type: "webhookTrigger", name: "Webhook" });
    const fakeUrl = "http://localhost:8080/api/v1/hooks/test-token-123";
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });

    // 1. None -> flush fails -> shows save error, does NOT call createWebhook
    const flushFail = vi.fn(async () => false);
    const createSpy = vi.fn(async (): Promise<CreateWebhookActionResult> => ({
      ok: true,
      url: fakeUrl,
    }));
    const loadEmpty = vi.fn(async (): Promise<ListWebhooksActionResult> => ({
      ok: true,
      endpoints: [],
    }));

    const { unmount } = render(
      <StepSettingsPanel
        node={webhook}
        allNodes={[webhook]}
        editable={true}
        parameterSchema={WEBHOOK_SCHEMA}
        workspaceSlug="acme"
        workflowId="00000000-0000-0000-0000-000000000001"
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onFlushAutosave={flushFail}
        loadWebhooks={loadEmpty}
        createWebhook={createSpy}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create web address" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Create web address" }));
    await waitFor(() => {
      expect(screen.getByText("Save your changes first, then try again.")).toBeTruthy();
    });
    expect(createSpy).not.toHaveBeenCalled();
    unmount();

    // 2. None -> flush succeeds -> creates and shows URL + Copy button
    const flushOk = vi.fn(async () => true);
    const { unmount: unmount2 } = render(
      <StepSettingsPanel
        node={webhook}
        allNodes={[webhook]}
        editable={true}
        parameterSchema={WEBHOOK_SCHEMA}
        workspaceSlug="acme"
        workflowId="00000000-0000-0000-0000-000000000001"
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onFlushAutosave={flushOk}
        loadWebhooks={loadEmpty}
        createWebhook={createSpy}
      />,
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create web address" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Create web address" }));
    await waitFor(() => {
      expect((screen.getByLabelText("Web address") as HTMLInputElement).value).toBe(fakeUrl);
    });
    expect(screen.getByText("Copy it now. For safety it is shown only once.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Copy" }));
    await waitFor(() => {
      expect(writeText).toHaveBeenCalledWith(fakeUrl);
      expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
    });
    unmount2();

    // 3. Exists -> shows hidden message + Get a new address -> confirm -> rotates
    const loadExisting = vi.fn(async (): Promise<ListWebhooksActionResult> => ({
      ok: true,
      endpoints: [{ nodeId: "w1", createdAt: new Date().toISOString() }],
    }));
    const createRotated = vi.fn(async (): Promise<CreateWebhookActionResult> => ({
      ok: true,
      url: "http://localhost:8080/api/v1/hooks/rotated-token",
    }));
    const { unmount: unmount3 } = render(
      <StepSettingsPanel
        node={webhook}
        allNodes={[webhook]}
        editable={true}
        parameterSchema={WEBHOOK_SCHEMA}
        workspaceSlug="acme"
        workflowId="00000000-0000-0000-0000-000000000001"
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onFlushAutosave={flushOk}
        loadWebhooks={loadExisting}
        createWebhook={createRotated}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/It is hidden for safety/)).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Get a new address" }));
    expect(screen.getByText("The old address will stop working. Continue?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => {
      expect(createRotated).toHaveBeenCalledTimes(1);
      expect(screen.getByLabelText("Web address")).toBeTruthy();
    });
    unmount3();

    // 4. Read-only viewer -> shows existence only, no buttons; error messages contain no URL
    const { unmount: unmount4 } = render(
      <StepSettingsPanel
        node={webhook}
        allNodes={[webhook]}
        editable={false}
        parameterSchema={WEBHOOK_SCHEMA}
        workspaceSlug="acme"
        workflowId="00000000-0000-0000-0000-000000000001"
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        loadWebhooks={loadExisting}
      />,
    );
    await waitFor(() => {
      expect(screen.getByText(/It is hidden for safety/)).toBeTruthy();
    });
    expect(screen.queryByRole("button", { name: "Get a new address" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Create web address" })).toBeNull();
    unmount4();

    const createUnavailable = vi.fn(async (): Promise<CreateWebhookActionResult> => ({
      ok: false,
      kind: "unavailable",
    }));
    render(
      <StepSettingsPanel
        node={webhook}
        allNodes={[webhook]}
        editable={true}
        parameterSchema={WEBHOOK_SCHEMA}
        workspaceSlug="acme"
        workflowId="00000000-0000-0000-0000-000000000001"
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onFlushAutosave={flushOk}
        loadWebhooks={loadEmpty}
        createWebhook={createUnavailable}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Create web address" })).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Create web address" }));
    await waitFor(() => {
      const alertText = screen.getByRole("alert").textContent ?? "";
      expect(alertText).toContain("Flowloom is unavailable");
      expect(alertText).not.toContain("/api/v1/hooks");
    });
  });

  it("shows fx badge when a field contains an expression, reports unclosed expression, and shows help line", () => {
    const onUpdateParameters = vi.fn();
    const onFormErrorChange = vi.fn();
    const setNode = makeNode({
      id: "s1",
      type: "set",
      name: "Set",
      parameters: { values: { greeting: "Hello" }, keepInput: true },
    });

    render(
      <StepSettingsPanel
        node={setNode}
        allNodes={[setNode]}
        editable={true}
        parameterSchema={SET_SCHEMA}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={onUpdateParameters}
        onFormErrorChange={onFormErrorChange}
      />,
    );

    expect(screen.queryByLabelText("Uses an expression")).toBeNull();
    expect(
      screen.getByText(/Insert data with \{\{ \}\}, e\.g\. \{\{ \$json\.body\.email \}\}/),
    ).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Value 1 value"), {
      target: { value: "Hi {{ $json.body.name }}" },
    });
    expect(screen.getByLabelText("Uses an expression")).toBeTruthy();
    expect(onFormErrorChange).toHaveBeenLastCalledWith("s1", null);

    fireEvent.change(screen.getByLabelText("Value 1 value"), {
      target: { value: "Hi {{ $json.x" },
    });
    expect(screen.getByText("Close the expression with }}")).toBeTruthy();
    expect(onFormErrorChange).toHaveBeenLastCalledWith("s1", "Close the expression with }}");
  });

  it("shows live ExpressionErrorHint with aria-invalid and reports form error after debounce", async () => {
    const onFormErrorChange = vi.fn();
    const validateExpressions = vi.fn(async (texts: string[]) => ({
      ok: true as const,
      results: texts.map((t) =>
        t.includes("$json.")
          ? { errors: [{ start: 11, end: 12, message: "Expected property name" }] }
          : { errors: [] },
      ),
    }));

    const setNode = makeNode({
      id: "s1",
      type: "set",
      name: "Set",
      parameters: { values: { greeting: "Hello" }, keepInput: true },
    });

    render(
      <StepSettingsPanel
        node={setNode}
        allNodes={[setNode]}
        editable={true}
        parameterSchema={SET_SCHEMA}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onFormErrorChange={onFormErrorChange}
        validateExpressions={validateExpressions}
      />,
    );

    const input = screen.getByLabelText("Value 1 value");
    fireEvent.change(input, { target: { value: "Hi {{ $json. }}" } });

    await waitFor(
      () => {
        expect(validateExpressions).toHaveBeenCalledWith(["Hi {{ $json. }}"]);
        expect(screen.getByText("Expected property name")).toBeTruthy();
        expect(onFormErrorChange).toHaveBeenLastCalledWith("s1", "Expected property name");
      },
      { timeout: 2_000 },
    );
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const describedBy = input.getAttribute("aria-describedby");
    expect(describedBy).toBeTruthy();
    expect(document.getElementById(describedBy!)?.querySelector("mark")?.textContent).toBe(".");
  });

  it("reopens an If node with greaterThan and an empty value as Number (not Text)", () => {
    const ifNode = makeNode({
      id: "if1",
      type: "if",
      name: "If",
      parameters: { path: "amount", operator: "greaterThan", value: "" },
    });

    render(
      <StepSettingsPanel
        node={ifNode}
        allNodes={[ifNode]}
        editable={true}
        parameterSchema={IF_SCHEMA}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );

    const valueTypeSelect = screen.getByLabelText("Value type") as HTMLSelectElement;
    expect(valueTypeSelect.value).toBe("number");
  });

  it("consumes focusRequestSeq once and only focuses again on a new request", () => {
    const node = makeNode({ id: "s1", type: "set", name: "Mark VIP" });
    const onFocusRequestHandled = vi.fn();

    const { rerender } = render(
      <>
        <button type="button">Outside</button>
        <StepSettingsPanel
          node={node}
          allNodes={[node]}
          editable={true}
          focusRequestSeq={1}
          onFocusRequestHandled={onFocusRequestHandled}
          onClose={vi.fn()}
          onRename={vi.fn()}
          onUpdateParameters={vi.fn()}
        />
      </>,
    );

    const nameInput = screen.getByLabelText("Name");
    const outsideBtn = screen.getByRole("button", { name: "Outside" });
    expect(document.activeElement).toBe(nameInput);
    expect(onFocusRequestHandled).toHaveBeenCalledWith(1);

    // Move focus away; re-rendering with the same seq or 0 must not steal focus.
    outsideBtn.focus();
    expect(document.activeElement).toBe(outsideBtn);

    rerender(
      <>
        <button type="button">Outside</button>
        <StepSettingsPanel
          node={node}
          allNodes={[node]}
          editable={true}
          focusRequestSeq={1}
          onFocusRequestHandled={onFocusRequestHandled}
          onClose={vi.fn()}
          onRename={vi.fn()}
          onUpdateParameters={vi.fn()}
        />
      </>,
    );
    expect(document.activeElement).toBe(outsideBtn);

    // Remounting after consumption (seq=0) must not move focus.
    rerender(
      <>
        <button type="button">Outside</button>
        <StepSettingsPanel
          key="remounted"
          node={node}
          allNodes={[node]}
          editable={true}
          focusRequestSeq={0}
          onFocusRequestHandled={onFocusRequestHandled}
          onClose={vi.fn()}
          onRename={vi.fn()}
          onUpdateParameters={vi.fn()}
        />
      </>,
    );
    expect(document.activeElement).toBe(outsideBtn);

    // A second request for the same step focuses Name again.
    rerender(
      <>
        <button type="button">Outside</button>
        <StepSettingsPanel
          key="remounted"
          node={node}
          allNodes={[node]}
          editable={true}
          focusRequestSeq={2}
          onFocusRequestHandled={onFocusRequestHandled}
          onClose={vi.fn()}
          onRename={vi.fn()}
          onUpdateParameters={vi.fn()}
        />
      </>,
    );
    expect(document.activeElement).toBe(screen.getByLabelText("Name"));
    expect(onFocusRequestHandled).toHaveBeenCalledWith(2);
  });
});
