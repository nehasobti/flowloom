import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StepTestRecord } from "@/lib/canvas/step-test";
import type { RunDetailResponse } from "@/lib/run-types";
import type { WorkflowGraph, WorkflowNode } from "@/lib/workflow-types";
import { DataPanel } from "./DataPanel";
import { StepSettingsPanel } from "./StepSettingsPanel";

const SET_NODE: WorkflowNode = {
  id: "n-set",
  type: "set",
  name: "Tag",
  parameters: { values: { city: "Paris" } },
  position: { x: 200, y: 0 },
};

const TRIGGER_NODE: WorkflowNode = {
  id: "n-trigger",
  type: "manualTrigger",
  name: "Start",
  parameters: {},
  position: { x: 0, y: 0 },
};

const IF_NODE: WorkflowNode = {
  id: "n-if",
  type: "if",
  name: "Check",
  parameters: { path: "score", operator: "greaterThan", value: 10 },
  position: { x: 300, y: 0 },
};

const GRAPH: WorkflowGraph = {
  nodes: [TRIGGER_NODE, SET_NODE, IF_NODE],
  edges: [
    { source: "n-trigger", sourceOutput: "main", target: "n-set" },
    { source: "n-set", sourceOutput: "main", target: "n-if" },
  ],
};

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

describe("StepSettingsPanel Test this step button & popover", () => {
  it("hides Test this step for viewers and triggers, and exposes disabled reason in tooltip and aria-describedby", () => {
    const onRunStepTest = vi.fn(async () => ({ ok: true, errorMessage: null }));

    // Viewer -> hidden
    const { rerender } = render(
      <StepSettingsPanel
        node={SET_NODE}
        allNodes={GRAPH.nodes}
        editable={false}
        graph={GRAPH}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onRunStepTest={onRunStepTest}
      />,
    );
    expect(screen.queryByRole("button", { name: "Test this step" })).toBeNull();

    // Trigger -> hidden
    rerender(
      <StepSettingsPanel
        node={TRIGGER_NODE}
        allNodes={GRAPH.nodes}
        editable={true}
        graph={GRAPH}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onRunStepTest={onRunStepTest}
      />,
    );
    expect(screen.queryByRole("button", { name: "Test this step" })).toBeNull();

    // Editor on Set with problem -> disabled with tooltip + aria-describedby
    rerender(
      <StepSettingsPanel
        node={SET_NODE}
        allNodes={GRAPH.nodes}
        editable={true}
        graph={GRAPH}
        stepProblemReason="URL is required"
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onRunStepTest={onRunStepTest}
      />,
    );
    const btn = screen.getByRole("button", { name: "Test this step" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.title).toBe("URL is required");
    expect(btn.getAttribute("aria-description")).toBe("URL is required");
  });

  it("opens Test <step name>, supports Reset, and works when storage is blocked", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("Blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Blocked");
    });

    const sampleRun: RunDetailResponse = {
      id: "01900000-0000-7000-8000-000000000001",
      workflowId: "wf-1",
      status: "succeeded",
      triggerType: "manual",
      payload: {},
      createdAt: "2026-12-24T10:00:00Z",
      startedAt: "2026-12-24T10:00:00Z",
      finishedAt: "2026-12-24T10:00:01Z",
      error: null,
      nodes: [
        {
          nodeId: "n-set",
          name: "Tag",
          type: "set",
          status: "succeeded",
          attempt: 1,
          input: { fromRun: true },
          output: { city: "Paris" },
          outputPort: "main",
          error: null,
          startedAt: "2026-12-24T10:00:00Z",
          finishedAt: "2026-12-24T10:00:01Z",
        },
      ],
    };

    render(
      <StepSettingsPanel
        node={SET_NODE}
        allNodes={GRAPH.nodes}
        editable={true}
        workflowId="wf-1"
        graph={GRAPH}
        sampleRun={sampleRun}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onRunStepTest={vi.fn(async () => ({ ok: true, errorMessage: null }))}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Test this step" }));
    expect(screen.getByRole("dialog", { name: "Test Tag" })).toBeTruthy();
    expect(screen.getByText("This runs the step for real. Other steps do not run.")).toBeTruthy();

    const textarea = screen.getByLabelText("Sample input JSON") as HTMLTextAreaElement;
    expect(textarea.value).toBe(JSON.stringify({ fromRun: true }, null, 2));

    fireEvent.change(textarea, { target: { value: '{"edited":1}' } });
    expect(textarea.value).toBe('{"edited":1}');

    fireEvent.click(screen.getByRole("button", { name: "Reset" }));
    expect(textarea.value).toBe(JSON.stringify({ fromRun: true }, null, 2));
  });
});

describe("DataPanel step test results", () => {
  it("shows Waiting to start, Running, branch output, failed error, and Show run data / Show test result toggle", () => {
    const sampleRun: RunDetailResponse = {
      id: "01900000-0000-7000-8000-000000000001",
      workflowId: "wf-1",
      status: "succeeded",
      triggerType: "manual",
      payload: {},
      createdAt: "2026-12-24T10:00:00Z",
      startedAt: "2026-12-24T10:00:00Z",
      finishedAt: "2026-12-24T10:00:01Z",
      error: null,
      nodes: [
        {
          nodeId: "n-if",
          name: "Check",
          type: "if",
          status: "succeeded",
          attempt: 1,
          input: { score: 5 },
          output: { fromRun: "yes" },
          outputPort: "false",
          error: null,
          startedAt: "2026-12-24T10:00:00Z",
          finishedAt: "2026-12-24T10:00:01Z",
        },
      ],
    };

    const queuedTest: StepTestRecord = {
      runId: "r-test",
      nodeId: "n-if",
      status: "queued",
      execution: null,
      errorMessage: null,
      timedOut: false,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };

    const { rerender } = render(
      <DataPanel
        node={IF_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={sampleRun}
        stepTest={null}
        stepTestSeq={0}
      />,
    );

    // Triggering a test opens Output tab and shows "Waiting to start…"
    rerender(
      <DataPanel
        node={IF_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={sampleRun}
        stepTest={queuedTest}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByText("Waiting to start…")).toBeTruthy();

    // Running state
    rerender(
      <DataPanel
        node={IF_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={sampleRun}
        stepTest={{ ...queuedTest, status: "running" }}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByText("Running…")).toBeTruthy();

    // Succeeded state with branch outcome & toggle to run data
    const succeededTest: StepTestRecord = {
      ...queuedTest,
      status: "succeeded",
      finishedAt: new Date().toISOString(),
      execution: {
        nodeId: "n-if",
        name: "Check",
        type: "if",
        status: "succeeded",
        attempt: 1,
        input: { score: 99 },
        output: { fromTest: "yes" },
        outputPort: "true",
        error: null,
        startedAt: new Date().toISOString(),
        finishedAt: new Date().toISOString(),
      },
    };
    rerender(
      <DataPanel
        node={IF_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={sampleRun}
        stepTest={succeededTest}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByText("Took the true branch")).toBeTruthy();
    expect(screen.getByText(/From a test/)).toBeTruthy();
    expect(screen.getByText("fromTest")).toBeTruthy();

    // Switch to run data and back
    fireEvent.click(screen.getByRole("button", { name: "Show run data" }));
    expect(screen.getByText("Took the false branch")).toBeTruthy();
    expect(screen.getByText("fromRun")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Show test result" }));
    expect(screen.getByText("Took the true branch")).toBeTruthy();
    expect(screen.getByText("fromTest")).toBeTruthy();

    // Failed state shows error message
    const failedTest: StepTestRecord = {
      ...queuedTest,
      status: "failed",
      errorMessage: "HTTP target address is blocked",
      finishedAt: new Date().toISOString(),
    };
    rerender(
      <DataPanel
        node={IF_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={sampleRun}
        stepTest={failedTest}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByRole("alert").textContent).toContain("HTTP target address is blocked");
  });

  it("shows timeout while queued or running, connection error with recovery, and hides From a test on Input tab", () => {
    const baseTest: StepTestRecord = {
      runId: "r-test",
      nodeId: "n-set",
      status: "queued",
      execution: null,
      errorMessage: null,
      timedOut: false,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    };

    const { rerender } = render(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={null}
        stepTest={{ ...baseTest, status: "queued", timedOut: true }}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("This test is taking too long. Try again.");

    // Timed out while running also shows timeout message (not "Running…")
    rerender(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={null}
        stepTest={{ ...baseTest, status: "running", timedOut: true }}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("This test is taking too long. Try again.");

    // Connection error while queued shows the error, then clears when connection recovers
    rerender(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={null}
        stepTest={{
          ...baseTest,
          status: "queued",
          errorMessage: "Flowloom is unavailable. Retrying…",
        }}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByRole("alert").textContent).toBe("Flowloom is unavailable. Retrying…");

    rerender(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={null}
        stepTest={{ ...baseTest, status: "running", errorMessage: null }}
        stepTestSeq={1}
      />,
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Running…")).toBeTruthy();

    // Succeeded test with no loaded run: Output shows "From a test …", Input tab must NOT
    rerender(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={null}
        stepTest={{
          ...baseTest,
          status: "succeeded",
          finishedAt: new Date().toISOString(),
          execution: {
            nodeId: "n-set",
            name: "Tag",
            type: "set",
            status: "succeeded",
            attempt: 1,
            input: {},
            output: { city: "Paris" },
            outputPort: "main",
            error: null,
            startedAt: new Date().toISOString(),
            finishedAt: new Date().toISOString(),
          },
        }}
        stepTestSeq={1}
      />,
    );
    expect(screen.getByText(/From a test/)).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: "Input" }));
    expect(screen.queryByText(/From a test/)).toBeNull();
    expect(screen.getByText("Run the workflow to see data here")).toBeTruthy();
  });
});
