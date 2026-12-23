import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { parseParameterSchema } from "@/lib/canvas/parameter-schema";
import { SAMPLE_HTTP_SCHEMA_JSON } from "@/lib/canvas/parameter-schema.test";
import type { WorkflowNode } from "@/lib/workflow-types";
import { SchemaForm } from "./SchemaForm";
import { StepSettingsPanel } from "./StepSettingsPanel";

afterEach(cleanup);

const HTTP_SCHEMA = parseParameterSchema(SAMPLE_HTTP_SCHEMA_JSON)!;

const EMPTY_SOURCES = {
  functions: [],
  stepNames: [],
  sampleInput: null,
  sampleOutputsByName: null,
};

describe("SchemaForm", () => {
  it("renders all widgets, toggles visibleWhen while preserving typed JSON text, keeps unknown extra keys, and never edits on open", () => {
    const onUpdateParameters = vi.fn();
    const onLocalErrorChange = vi.fn();

    render(
      <SchemaForm
        schema={HTTP_SCHEMA}
        nodeId="h1"
        parameters={{
          method: "POST",
          url: "https://api.example.com/items",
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

    // All widgets visible for POST
    expect(screen.getByLabelText("Method")).toBeTruthy();
    expect(screen.getByLabelText("URL")).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Add header" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "+ Add query" })).toBeTruthy();
    expect(screen.getByLabelText("Body (JSON)")).toBeTruthy();
    expect(screen.getByLabelText("Timeout (seconds)")).toBeTruthy();
    expect(screen.getByLabelText("Follow redirects")).toBeTruthy();

    // Edit Body text, switch POST -> GET (hides Body and removes it from draft, preserves extraUnknownKey)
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

    // Add a header row and check aria-labels
    fireEvent.click(screen.getByRole("button", { name: "+ Add header" }));
    expect(screen.getByLabelText("Header 1 name")).toBeTruthy();
    expect(screen.getByLabelText("Header 1 value")).toBeTruthy();
    expect(screen.getByLabelText("Remove header 1")).toBeTruthy();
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
    expect((screen.getByLabelText("Header 1 value") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Query 1 name") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Query 1 value") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Body (JSON)") as HTMLTextAreaElement).disabled).toBe(true);
    expect((screen.getByLabelText("Timeout (seconds)") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Follow redirects") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "+ Add header" })).toBeNull();
    expect(screen.queryByRole("button", { name: "+ Add query" })).toBeNull();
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
});
