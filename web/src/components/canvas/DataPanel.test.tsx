import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GetRunActionResult } from "@/app/w/run-actions";
import type { RunDetailResponse } from "@/lib/run-types";
import type { WorkflowGraph, WorkflowNode } from "@/lib/workflow-types";
import { DataPanel } from "./DataPanel";

const TRIGGER_NODE: WorkflowNode = {
  id: "t1",
  type: "manualTrigger",
  name: "Start",
  parameters: {},
  position: { x: 0, y: 0 },
};

const SET_NODE: WorkflowNode = {
  id: "s1",
  type: "set",
  name: "Format",
  parameters: {},
  position: { x: 200, y: 0 },
};

const GRAPH: WorkflowGraph = {
  nodes: [TRIGGER_NODE, SET_NODE],
  edges: [{ source: "t1", sourceOutput: "main", target: "s1" }],
};

function makeRun(overrides?: Partial<RunDetailResponse>): RunDetailResponse {
  return {
    id: "run-1",
    workflowId: "wf-1",
    status: "succeeded",
    triggerType: "manual",
    payload: { customer: { city: "Paris" } },
    createdAt: new Date(Date.now() - 180_000).toISOString(),
    startedAt: new Date(Date.now() - 180_000).toISOString(),
    finishedAt: new Date(Date.now() - 180_000).toISOString(),
    error: null,
    nodes: [
      {
        nodeId: "t1",
        name: "Start",
        type: "manualTrigger",
        status: "succeeded",
        attempt: 1,
        input: {},
        output: { customer: { city: "Paris" }, "first name": "Dana" },
        outputPort: "main",
        error: null,
        startedAt: null,
        finishedAt: null,
      },
      {
        nodeId: "s1",
        name: "Format",
        type: "set",
        status: "succeeded",
        attempt: 1,
        input: { customer: { city: "Paris" }, "first name": "Dana" },
        output: { greeting: "Hi Dana" },
        outputPort: "main",
        error: null,
        startedAt: null,
        finishedAt: null,
      },
    ],
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("DataPanel", () => {
  it("starts closed, remembers open state in localStorage, and works when storage is blocked", () => {
    const { unmount } = render(
      <DataPanel node={SET_NODE} graph={GRAPH} editable={true} sampleRun={null} />,
    );
    const toggle = screen.getByRole("button", { name: /^Data/ });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Run the workflow to see data here")).toBeTruthy();
    unmount();

    // Re-mounted panel remembers open state
    const { unmount: unmount2 } = render(
      <DataPanel node={SET_NODE} graph={GRAPH} editable={true} sampleRun={null} />,
    );
    expect(screen.getByRole("button", { name: /^Data/ }).getAttribute("aria-expanded")).toBe(
      "true",
    );
    unmount2();

    // Blocked storage must not throw
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Blocked", "SecurityError");
    });
    render(<DataPanel node={SET_NODE} graph={GRAPH} editable={true} sampleRun={null} />);
    const blockedToggle = screen.getByRole("button", { name: /^Data/ });
    expect(blockedToggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(blockedToggle);
    expect(blockedToggle.getAttribute("aria-expanded")).toBe("true");
  });

  it("shows Load last run, Retry on error, unauthorized callback, and ignores a late answer if another run opens", async () => {
    window.localStorage.setItem("flowloom.dataPanel.open", "1");

    // Error -> Retry -> success
    const fetchRun = vi
      .fn<(runId: string) => Promise<GetRunActionResult>>()
      .mockResolvedValueOnce({ kind: "unavailable" })
      .mockResolvedValueOnce({ kind: "ok", run: makeRun() });
    const onSampleRunLoaded = vi.fn();

    const { unmount } = render(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={null}
        latestFinishedRunId="run-1"
        fetchRun={fetchRun}
        onSampleRunLoaded={onSampleRunLoaded}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Load last run" }));
    await waitFor(() => {
      expect(screen.getByText("Could not load the run")).toBeTruthy();
    });
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(onSampleRunLoaded).toHaveBeenCalledWith(expect.objectContaining({ id: "run-1" }));
    });
    unmount();

    // Late answer ignored when another run becomes sampleRun while loading
    let resolveDeferred!: (res: GetRunActionResult) => void;
    const deferredFetch = vi.fn(
      () =>
        new Promise<GetRunActionResult>((resolve) => {
          resolveDeferred = resolve;
        }),
    );
    const onLateLoaded = vi.fn();
    const { rerender } = render(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={null}
        latestFinishedRunId="run-old"
        fetchRun={deferredFetch}
        onSampleRunLoaded={onLateLoaded}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Load last run" }));
    expect(deferredFetch).toHaveBeenCalledWith("run-old");

    // User opens another run before the fetch finishes
    rerender(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={makeRun({ id: "run-newer" })}
        latestFinishedRunId="run-old"
        fetchRun={deferredFetch}
        onSampleRunLoaded={onLateLoaded}
      />,
    );

    resolveDeferred({ kind: "ok", run: makeRun({ id: "run-old" }) });
    await Promise.resolve();
    expect(onLateLoaded).not.toHaveBeenCalled();
  });

  it("handles missing step, trigger Input/Output default, failed step error, views, keyboard insert, and viewer read-only mode", () => {
    window.localStorage.setItem("flowloom.dataPanel.open", "1");

    // Step not in run
    const runWithoutSet = makeRun({ nodes: [makeRun().nodes[0]!] });
    const { unmount: unmountMissing } = render(
      <DataPanel node={SET_NODE} graph={GRAPH} editable={true} sampleRun={runWithoutSet} />,
    );
    expect(screen.getByText("This step did not run in that run")).toBeTruthy();
    unmountMissing();

    // Trigger opens Output first; Input shows "This step has no input"
    const { unmount: unmountTrigger } = render(
      <DataPanel node={TRIGGER_NODE} graph={GRAPH} editable={true} sampleRun={makeRun()} />,
    );
    expect(screen.getByRole("tab", { name: "Output" }).getAttribute("aria-selected")).toBe("true");
    // Output is read-only: no Insert buttons
    expect(screen.queryByRole("button", { name: /^Insert / })).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: "Input" }));
    expect(screen.getByText("This step has no input")).toBeTruthy();
    unmountTrigger();

    // Failed step shows error message in Output
    const failedRun = makeRun({
      nodes: [
        makeRun().nodes[0]!,
        {
          ...makeRun().nodes[1]!,
          status: "failed",
          output: null,
          error: { code: "http_error", message: "Connection timed out" },
        },
      ],
    });
    const { unmount: unmountFailed } = render(
      <DataPanel node={SET_NODE} graph={GRAPH} editable={true} sampleRun={failedRun} />,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Output" }));
    expect(screen.getByText("Connection timed out")).toBeTruthy();
    unmountFailed();

    // Editor: expand object, insert via button click, switch to Table and JSON, switch From earlier step
    const onInsertField = vi.fn().mockReturnValue(null);
    const { unmount: unmountEditor } = render(
      <DataPanel
        node={SET_NODE}
        graph={GRAPH}
        editable={true}
        sampleRun={makeRun()}
        onInsertField={onInsertField}
      />,
    );
    expect(screen.getByText(/From a run 3 min ago/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand customer" }));
    const insertCity = screen.getByRole("button", { name: "Insert $json.customer.city" });
    fireEvent.click(insertCity);
    expect(onInsertField).toHaveBeenCalledWith({
      expressionPath: "$json.customer.city",
      source: "input",
      fieldPath: "customer.city",
    });

    // Switch From to earlier step "Start"
    fireEvent.change(screen.getByLabelText("From"), { target: { value: "t1" } });
    fireEvent.click(
      screen.getByRole("button", { name: 'Insert $node["Start"].json["first name"]' }),
    );
    expect(onInsertField).toHaveBeenLastCalledWith({
      expressionPath: '$node["Start"].json["first name"]',
      source: "node",
      fieldPath: null,
    });

    // Table view & JSON view
    fireEvent.click(screen.getByRole("button", { name: "Table" }));
    expect(screen.getByText("Dana")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "JSON" }));
    expect(screen.getByText('"Dana"')).toBeTruthy();
    unmountEditor();

    // Viewer mode: sees data, no Insert buttons
    render(<DataPanel node={SET_NODE} graph={GRAPH} editable={false} sampleRun={makeRun()} />);
    expect(screen.getByText("customer")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Insert / })).toBeNull();
  });
});
