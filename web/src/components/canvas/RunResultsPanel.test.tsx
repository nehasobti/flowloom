import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RunDetailResponse } from "@/lib/run-types";
import { RunResultsPanel } from "./RunResultsPanel";

afterEach(cleanup);

function makeSampleRun(): RunDetailResponse {
  return {
    id: "run-1",
    workflowId: "wf-1",
    status: "succeeded",
    triggerType: "manual",
    payload: { name: "Dana", amount: 250 },
    createdAt: "2026-12-18T10:00:00Z",
    startedAt: "2026-12-18T10:00:00.100Z",
    finishedAt: "2026-12-18T10:00:00.500Z",
    error: null,
    nodes: [
      {
        nodeId: "mark-vip",
        name: "Mark VIP",
        type: "set",
        status: "succeeded",
        attempt: 2,
        input: { name: "Dana", amount: 250 },
        output: { name: "Dana", amount: 250, tier: "vip" },
        outputPort: "main",
        error: null,
        startedAt: "2026-12-18T10:00:00.300Z",
        finishedAt: "2026-12-18T10:00:00.450Z",
      },
      {
        nodeId: "big-deal",
        name: "Big deal?",
        type: "if",
        status: "succeeded",
        attempt: 1,
        input: { name: "Dana", amount: 250 },
        output: { name: "Dana", amount: 250 },
        outputPort: "true",
        error: null,
        startedAt: "2026-12-18T10:00:00.200Z",
        finishedAt: "2026-12-18T10:00:00.250Z",
      },
      {
        nodeId: "start",
        name: "Start",
        type: "manualTrigger",
        status: "succeeded",
        attempt: 1,
        input: { name: "Dana", amount: 250 },
        output: { name: "Dana", amount: 250 },
        outputPort: "main",
        error: null,
        startedAt: "2026-12-18T10:00:00.100Z",
        finishedAt: "2026-12-18T10:00:00.120Z",
      },
    ],
  };
}

describe("RunResultsPanel", () => {
  it("orders steps by startedAt, shows attempt > 1, supports selection and If branch text", () => {
    const onSelectNode = vi.fn();
    const run = makeSampleRun();

    const { rerender } = render(
      <RunResultsPanel
        run={run}
        loading={false}
        pollError={null}
        timedOut={false}
        selectedNodeId={null}
        onSelectNode={onSelectNode}
      />,
    );

    const options = screen.getAllByRole("option");
    expect(options.map((el) => el.textContent)).toEqual([
      expect.stringContaining("Start"),
      expect.stringContaining("Big deal?"),
      expect.stringContaining("Mark VIP"),
    ]);

    // Only attempt > 1 shows "attempt N"
    expect(options[0]!.textContent).not.toContain("attempt");
    expect(options[2]!.textContent).toContain("attempt 2");

    // Keyboard ArrowDown from Start selects Big deal?
    fireEvent.keyDown(options[0]!, { key: "ArrowDown" });
    expect(onSelectNode).toHaveBeenCalledWith("big-deal");

    // When Big deal? is selected, panel shows "Took the true branch"
    rerender(
      <RunResultsPanel
        run={run}
        loading={false}
        pollError={null}
        timedOut={false}
        selectedNodeId="big-deal"
        onSelectNode={onSelectNode}
      />,
    );
    expect(screen.getByText("Took the true branch")).toBeTruthy();
  });

  it("renders run-level error box and timeout message", () => {
    const failedRun: RunDetailResponse = {
      ...makeSampleRun(),
      status: "failed",
      error: {
        code: "worker_lost",
        message: "Worker stopped responding 3 times while running this node",
      },
    };

    render(
      <RunResultsPanel
        run={failedRun}
        loading={false}
        pollError={null}
        timedOut={true}
        selectedNodeId="start"
        onSelectNode={vi.fn()}
      />,
    );

    expect(screen.getByText("worker_lost")).toBeTruthy();
    expect(
      screen.getByText("Worker stopped responding 3 times while running this node"),
    ).toBeTruthy();
    expect(screen.getByText("Still running — refresh to check again")).toBeTruthy();
  });

  it("consumes focusRequestSeq once and does not steal focus on polls or selection changes", () => {
    const run = makeSampleRun();
    const onFocusRequestHandled = vi.fn();

    const { rerender } = render(
      <>
        <button type="button">Outside</button>
        <RunResultsPanel
          run={run}
          loading={false}
          pollError={null}
          timedOut={false}
          selectedNodeId="mark-vip"
          onSelectNode={vi.fn()}
          focusRequestSeq={1}
          onFocusRequestHandled={onFocusRequestHandled}
        />
      </>,
    );

    const markVipBtn = screen.getByRole("option", { name: /Mark VIP/ });
    const outsideBtn = screen.getByRole("button", { name: "Outside" });
    expect(document.activeElement).toBe(markVipBtn);
    expect(onFocusRequestHandled).toHaveBeenCalledWith(1);

    // Move focus away, then simulate a poll returning a new run object with the same seq.
    outsideBtn.focus();
    const polledRun: RunDetailResponse = {
      ...run,
      nodes: [...run.nodes],
    };
    rerender(
      <>
        <button type="button">Outside</button>
        <RunResultsPanel
          run={polledRun}
          loading={false}
          pollError={null}
          timedOut={false}
          selectedNodeId="mark-vip"
          onSelectNode={vi.fn()}
          focusRequestSeq={1}
          onFocusRequestHandled={onFocusRequestHandled}
        />
      </>,
    );
    expect(document.activeElement).toBe(outsideBtn);

    // Selection change to another node and back after consumption (seq=0) does not steal focus.
    rerender(
      <>
        <button type="button">Outside</button>
        <RunResultsPanel
          run={polledRun}
          loading={false}
          pollError={null}
          timedOut={false}
          selectedNodeId="start"
          onSelectNode={vi.fn()}
          focusRequestSeq={0}
          onFocusRequestHandled={onFocusRequestHandled}
        />
      </>,
    );
    rerender(
      <>
        <button type="button">Outside</button>
        <RunResultsPanel
          run={polledRun}
          loading={false}
          pollError={null}
          timedOut={false}
          selectedNodeId="mark-vip"
          onSelectNode={vi.fn()}
          focusRequestSeq={0}
          onFocusRequestHandled={onFocusRequestHandled}
        />
      </>,
    );
    expect(document.activeElement).toBe(outsideBtn);

    // A second request (seq=2) for the same step moves focus again.
    rerender(
      <>
        <button type="button">Outside</button>
        <RunResultsPanel
          run={polledRun}
          loading={false}
          pollError={null}
          timedOut={false}
          selectedNodeId="mark-vip"
          onSelectNode={vi.fn()}
          focusRequestSeq={2}
          onFocusRequestHandled={onFocusRequestHandled}
        />
      </>,
    );
    expect(document.activeElement).toBe(screen.getByRole("option", { name: /Mark VIP/ }));
    expect(onFocusRequestHandled).toHaveBeenCalledWith(2);
  });
});
