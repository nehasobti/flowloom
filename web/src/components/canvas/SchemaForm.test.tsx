import fs from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseParameterSchema, type ParameterSchema } from "@/lib/canvas/parameter-schema";
import type { WorkflowNode, WorkflowNodeType } from "@/lib/workflow-types";
import { SchemaForm } from "./SchemaForm";
import { StepSettingsPanel } from "./StepSettingsPanel";

afterEach(cleanup);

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
const HTTP_SCHEMA = SCHEMAS.get("httpRequest")!;
const SET_SCHEMA = SCHEMAS.get("set")!;
const IF_SCHEMA = SCHEMAS.get("if")!;

const EMPTY_SOURCES = {
  functions: [],
  stepNames: [],
  sampleInput: null,
  sampleOutputsByName: null,
};

describe("SchemaForm", () => {
  it("renders all HTTP widgets, toggles visibleWhen while preserving typed JSON text, keeps unknown extra keys and untouched numeric query values, and never edits on open", () => {
    const onUpdateParameters = vi.fn();
    const onLocalErrorChange = vi.fn();

    render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h1"
        parameters={{
          method: "POST",
          url: "https://api.example.com/items",
          query: { page: 5 },
          body: { hello: "world" },
          timeoutMs: 10_000,
          followRedirects: true,
          extraUnknownKey: "preserve-me",
        }}
        editable={true}
        onUpdateParameters={onUpdateParameters}
        onLocalErrorChange={onLocalErrorChange}
        suggestionSources={EMPTY_SOURCES}
      />,
    );

    // Opening must not emit a draft change
    expect(onUpdateParameters).not.toHaveBeenCalled();

    // Edit only the URL -> untouched numeric query value 5 stays 5 (not "5")
    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: "https://api.example.com/v2/items" },
    });
    const afterUrl = onUpdateParameters.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(afterUrl.query).toEqual({ page: 5 });
    expect(afterUrl.extraUnknownKey).toBe("preserve-me");

    // Edit Body text, switch POST -> GET (hides Body and removes it from draft)
    fireEvent.change(screen.getByLabelText("Body (JSON)"), {
      target: { value: '{"draft": 1}' },
    });
    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "GET" } });
    expect(screen.queryByLabelText("Body (JSON)")).toBeNull();
    const afterGet = onUpdateParameters.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(afterGet.method).toBe("GET");
    expect("body" in afterGet).toBe(false);
    expect(afterGet.extraUnknownKey).toBe("preserve-me");

    // Switch GET -> POST while panel stays open: typed body text returns
    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "POST" } });
    expect((screen.getByLabelText("Body (JSON)") as HTMLTextAreaElement).value).toBe(
      '{"draft": 1}',
    );
  });

  it("renders TypedMapField (Set) with read-only JSON preservation, row removal, and type replacement", () => {
    const onUpdateParameters = vi.fn();

    render(
      <SchemaForm
        schema={SET_SCHEMA}
        nodeId="s1"
        parameters={{
          values: {
            meta: { nested: true },
            tags: ["vip", "gold"],
            empty: null,
            label: "hello",
          },
          keepInput: true,
        }}
        editable={true}
        onUpdateParameters={onUpdateParameters}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );

    expect(screen.getAllByText("This value can't be edited here")).toHaveLength(3);

    // Editing the 4th row preserves meta, tags, and empty untouched
    fireEvent.change(screen.getByLabelText("Value 4 value"), { target: { value: "updated" } });
    const afterEdit = onUpdateParameters.mock.calls.at(-1)![1] as {
      values: Record<string, unknown>;
    };
    expect(afterEdit.values.meta).toEqual({ nested: true });
    expect(afterEdit.values.tags).toEqual(["vip", "gold"]);
    expect(afterEdit.values.empty).toBeNull();
    expect(afterEdit.values.label).toBe("updated");

    // Choosing a type on a read-only row replaces its value
    fireEvent.change(screen.getByLabelText("Value 3 type"), { target: { value: "boolean" } });
    const afterReplace = onUpdateParameters.mock.calls.at(-1)![1] as {
      values: Record<string, unknown>;
    };
    expect(afterReplace.values.empty).toBe(false);
  });

  it("renders TypedValueField (If) with numberWhen switching, exists hiding/restoring, and read-only JSON preservation", () => {
    const onUpdateParameters = vi.fn();

    render(
      <SchemaForm
        schema={IF_SCHEMA}
        nodeId="if1"
        parameters={{
          path: "meta",
          operator: "equals",
          value: { tier: "vip" },
        }}
        editable={true}
        onUpdateParameters={onUpdateParameters}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );

    expect(screen.getByText("This value can't be edited here")).toBeTruthy();
    expect(screen.getByText("True goes to the top output, False to the bottom.")).toBeTruthy();

    // Editing Field keeps the read-only object value intact
    fireEvent.change(screen.getByLabelText("Field"), { target: { value: "customer.meta" } });
    expect(onUpdateParameters.mock.calls.at(-1)![1]).toEqual({
      path: "customer.meta",
      operator: "equals",
      value: { tier: "vip" },
    });

    // Choosing a type replaces the read-only value, then switching to exists hides it and switching back restores it
    fireEvent.change(screen.getByLabelText("Value type"), { target: { value: "text" } });
    fireEvent.change(screen.getByLabelText("Value"), { target: { value: "vip" } });
    fireEvent.change(screen.getByLabelText("Condition"), { target: { value: "exists" } });
    expect(screen.queryByLabelText("Value")).toBeNull();
    const afterExists = onUpdateParameters.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect("value" in afterExists).toBe(false);

    fireEvent.change(screen.getByLabelText("Condition"), { target: { value: "equals" } });
    expect((screen.getByLabelText("Value") as HTMLInputElement).value).toBe("vip");

    // Switching to greaterThan switches type to Number
    fireEvent.change(screen.getByLabelText("Condition"), { target: { value: "greaterThan" } });
    expect((screen.getByLabelText("Value type") as HTMLSelectElement).value).toBe("number");
  });

  it("disables every field and hides add/remove buttons in viewer mode", () => {
    render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h1"
        parameters={{
          method: "POST",
          url: "https://api.example.com/items",
          headers: { Accept: "application/json" },
          query: { page: "1" },
          body: { ok: true },
          timeoutMs: 10_000,
          followRedirects: true,
        }}
        editable={false}
        onUpdateParameters={vi.fn()}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );

    expect((screen.getByLabelText("Method") as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText("URL") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Header 1 name") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Body (JSON)") as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByLabelText("Timeout (seconds)") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Follow redirects") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "+ Add header" })).toBeNull();
  });

  it("shows Retry state in StepSettingsPanel when schema is missing while keeping Name and Webhook address working", () => {
    const onRetry = vi.fn();
    const webhookNode: WorkflowNode = {
      id: "w1",
      type: "webhookTrigger",
      name: "Webhook",
      parameters: {},
      position: { x: 0, y: 0 },
    };

    render(
      <StepSettingsPanel
        node={webhookNode}
        allNodes={[webhookNode]}
        editable={true}
        parameterSchema={null}
        onRetryLoadNodeTypes={onRetry}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );

    expect(screen.getByLabelText("Name")).toBeTruthy();
    expect(
      screen.getByText(/Other apps can start this workflow by sending data to its web address/),
    ).toBeTruthy();
    expect(screen.getByText("Could not load settings")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("never rewrites untouched fields across edits (If bogus operator, HTTP lowercase method/null followRedirects, text body 123, null body, expression text body)", () => {
    // 1a. If step with operator "bogus": editing only Field keeps operator "bogus"
    const onUpdateIf = vi.fn();
    const { unmount: unmountIf } = render(
      <SchemaForm
        schema={IF_SCHEMA}
        nodeId="if-bogus"
        parameters={{ path: "amount", operator: "bogus", value: "10" }}
        editable={true}
        onUpdateParameters={onUpdateIf}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    fireEvent.change(screen.getByLabelText("Field"), { target: { value: "total" } });
    expect(onUpdateIf.mock.calls.at(-1)![1]).toEqual({
      path: "total",
      operator: "bogus",
      value: "10",
    });
    unmountIf();

    // 1b. HTTP request with method "post" and followRedirects null: editing only URL keeps both
    const onUpdateHttp1 = vi.fn();
    const { unmount: unmountHttp1 } = render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h-lower"
        parameters={{
          method: "post",
          url: "https://api.example.com/v1",
          followRedirects: null,
        }}
        editable={true}
        onUpdateParameters={onUpdateHttp1}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    fireEvent.change(screen.getByLabelText("URL"), {
      target: { value: "https://api.example.com/v2" },
    });
    expect(onUpdateHttp1.mock.calls.at(-1)![1]).toEqual({
      method: "post",
      url: "https://api.example.com/v2",
      followRedirects: null,
    });
    unmountHttp1();

    // 1c. HTTP request with text body "123": changing POST -> PUT keeps string "123" (not number 123)
    const onUpdateHttp2 = vi.fn();
    const { unmount: unmountHttp2 } = render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h-text123"
        parameters={{
          method: "POST",
          url: "https://api.example.com/items",
          body: "123",
        }}
        editable={true}
        onUpdateParameters={onUpdateHttp2}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "PUT" } });
    const afterPut123 = onUpdateHttp2.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(afterPut123.method).toBe("PUT");
    expect(afterPut123.body).toBe("123");
    unmountHttp2();

    // 1d. HTTP request with body null: changing POST -> PUT keeps body: null, and POST -> GET -> POST restores null
    const onUpdateHttp3 = vi.fn();
    const { unmount: unmountHttp3 } = render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h-nullbody"
        parameters={{
          method: "POST",
          url: "https://api.example.com/items",
          body: null,
        }}
        editable={true}
        onUpdateParameters={onUpdateHttp3}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "PUT" } });
    const afterPutNull = onUpdateHttp3.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect("body" in afterPutNull).toBe(true);
    expect(afterPutNull.body).toBeNull();

    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "GET" } });
    const afterGetNull = onUpdateHttp3.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect("body" in afterGetNull).toBe(false);

    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "POST" } });
    const afterPostNull = onUpdateHttp3.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect("body" in afterPostNull).toBe(true);
    expect(afterPostNull.body).toBeNull();
    unmountHttp3();

    // 1e. HTTP request with text body "{{ $json.body }}": changing POST -> PUT keeps it and shows no error
    const onUpdateHttp4 = vi.fn();
    const onLocalError4 = vi.fn();
    render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h-exprbody"
        parameters={{
          method: "POST",
          url: "https://api.example.com/items",
          body: "{{ $json.body }}",
        }}
        editable={true}
        onUpdateParameters={onUpdateHttp4}
        onLocalErrorChange={onLocalError4}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    fireEvent.change(screen.getByLabelText("Method"), { target: { value: "PUT" } });
    const afterPutExpr = onUpdateHttp4.mock.calls.at(-1)![1] as Record<string, unknown>;
    expect(afterPutExpr.method).toBe("PUT");
    expect(afterPutExpr.body).toBe("{{ $json.body }}");
    expect(screen.queryByText("Enter valid JSON")).toBeNull();
    expect(onLocalError4.mock.calls.at(-1)![0]).toBeNull();
  });

  it("shows a stored text body as JSON with quotes, does not save on open, and saves edited JSON text", () => {
    const onUpdateParameters = vi.fn();
    render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h-text-json"
        parameters={{
          method: "POST",
          url: "https://api.example.com/items",
          body: "{{ $json.body }}",
        }}
        editable={true}
        onUpdateParameters={onUpdateParameters}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );

    expect(onUpdateParameters).not.toHaveBeenCalled();
    const bodyInput = screen.getByLabelText("Body (JSON)") as HTMLTextAreaElement;
    expect(bodyInput.value).toBe('"{{ $json.body }}"');

    fireEvent.change(bodyInput, { target: { value: '"hello {{ $json.name }}"' } });
    expect(screen.queryByText("Enter valid JSON")).toBeNull();
    expect((onUpdateParameters.mock.calls.at(-1)![1] as Record<string, unknown>).body).toBe(
      "hello {{ $json.name }}",
    );
  });

  it("shows Choose… for a wrong or missing required select value, and saves when a valid option is chosen", () => {
    // Wrong operator
    const onUpdateWrong = vi.fn();
    const { unmount } = render(
      <SchemaForm
        schema={IF_SCHEMA}
        nodeId="if-wrong-op"
        parameters={{ path: "amount", operator: "bogus", value: "10" }}
        editable={true}
        onUpdateParameters={onUpdateWrong}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    const wrongSelect = screen.getByLabelText("Condition") as HTMLSelectElement;
    expect(wrongSelect.value).toBe("");
    expect(wrongSelect.selectedOptions[0]?.textContent).toBe("Choose…");

    fireEvent.change(wrongSelect, { target: { value: "equals" } });
    expect((onUpdateWrong.mock.calls.at(-1)![1] as Record<string, unknown>).operator).toBe(
      "equals",
    );
    unmount();

    // Missing required operator
    const onUpdateMissing = vi.fn();
    render(
      <SchemaForm
        schema={IF_SCHEMA}
        nodeId="if-missing-op"
        parameters={{ path: "amount", value: "10" }}
        editable={true}
        onUpdateParameters={onUpdateMissing}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    const missingSelect = screen.getByLabelText("Condition") as HTMLSelectElement;
    expect(missingSelect.value).toBe("");
    expect(missingSelect.selectedOptions[0]?.textContent).toBe("Choose…");

    fireEvent.change(missingSelect, { target: { value: "equals" } });
    expect((onUpdateMissing.mock.calls.at(-1)![1] as Record<string, unknown>).operator).toBe(
      "equals",
    );
  });

  it("shows server PARAMETER_INVALID alert inside StepSettingsPanel (including when schema failed to load)", () => {
    const onRetry = vi.fn();
    const httpNode: WorkflowNode = {
      id: "h1",
      type: "httpRequest",
      name: "HTTP request",
      parameters: { method: "GET", url: "http://my_host/items" },
      position: { x: 0, y: 0 },
    };

    const { rerender } = render(
      <StepSettingsPanel
        node={httpNode}
        allNodes={[httpNode]}
        editable={true}
        parameterSchema={HTTP_SCHEMA}
        serverParameterErrors={["Enter a valid http or https URL"]}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(screen.getByText("Enter a valid http or https URL")).toBeTruthy();

    // Also shown when schema failed to load alongside Retry button
    rerender(
      <StepSettingsPanel
        node={httpNode}
        allNodes={[httpNode]}
        editable={true}
        parameterSchema={null}
        onRetryLoadNodeTypes={onRetry}
        serverParameterErrors={["Enter a valid http or https URL"]}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(screen.getByText("Enter a valid http or https URL")).toBeTruthy();
    expect(screen.getByText("Could not load settings")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows hidden field error with Remove button for editors and message only for viewers (GET with stored body)", () => {
    const onUpdateParameters = vi.fn();
    const { rerender } = render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h-get-body"
        parameters={{
          method: "GET",
          url: "https://api.example.com/items",
          body: { stale: true },
        }}
        editable={true}
        onUpdateParameters={onUpdateParameters}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );

    expect(screen.getByText("Body is only allowed for POST, PUT, or PATCH")).toBeTruthy();
    const removeBtn = screen.getByRole("button", { name: "Remove Body (JSON)" });
    fireEvent.click(removeBtn);
    expect(onUpdateParameters).toHaveBeenCalledWith(
      "h-get-body",
      { method: "GET", url: "https://api.example.com/items" },
      { merge: false },
    );

    // Viewer sees the message without the Remove button
    rerender(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h-get-body"
        parameters={{
          method: "GET",
          url: "https://api.example.com/items",
          body: { stale: true },
        }}
        editable={false}
        onUpdateParameters={vi.fn()}
        onLocalErrorChange={vi.fn()}
        suggestionSources={EMPTY_SOURCES}
      />,
    );
    expect(screen.getByText("Body is only allowed for POST, PUT, or PATCH")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Remove Body (JSON)" })).toBeNull();
  });
});
