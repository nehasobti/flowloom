import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CanvasTopBar } from "./CanvasTopBar";

afterEach(cleanup);

describe("CanvasTopBar", () => {
  it("shows Ready when there are no validation errors", () => {
    render(
      <CanvasTopBar workspaceSlug="acme" workflowName="Lead routing" revision={2} errors={[]} />,
    );

    expect(screen.getByRole("heading", { name: "Lead routing" })).toBeTruthy();
    expect(screen.getByText("v2")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Ready");
    expect(screen.getByRole("link", { name: /Workflows/ }).getAttribute("href")).toBe("/w/acme");
  });

  it("shows singular and plural problem counts when validation errors exist", () => {
    const { rerender } = render(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Blank flow"
        revision={1}
        errors={[{ code: "EMPTY_GRAPH", nodeId: null, message: "Graph must not be empty" }]}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe("1 problem");

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Broken flow"
        revision={4}
        errors={[
          { code: "NO_TRIGGER", nodeId: null, message: "No trigger" },
          { code: "UNREACHABLE_NODE", nodeId: "n1", message: "Unreachable" },
        ]}
      />,
    );

    expect(screen.getByRole("status").textContent).toBe("2 problems");
  });

  it("enables Run when a Webhook trigger is present and disables with hint when no trigger exists", () => {
    const { rerender } = render(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Hook flow"
        revision={1}
        errors={[]}
        canRun={true}
        hasTrigger={true}
        isWebhookTrigger={true}
      />,
    );

    const runButton = screen.getByRole("button", { name: "Run" }) as HTMLButtonElement;
    expect(runButton.disabled).toBe(false);

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Hook flow"
        revision={1}
        errors={[]}
        canRun={true}
        hasTrigger={false}
        isWebhookTrigger={false}
      />,
    );

    const disabledRun = screen.getByRole("button", { name: "Run" }) as HTMLButtonElement;
    expect(disabledRun.disabled).toBe(true);
    expect(disabledRun.parentElement?.getAttribute("title")).toBe("Add a trigger to run from here");
  });

  it("shows Undo/Redo buttons with titles and disabled states for editors, hides for viewers, and disables in run view or conflict", () => {
    const onUndo = vi.fn();
    const onRedo = vi.fn();

    // Viewer (canRun=false): hidden
    const { rerender } = render(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={1}
        errors={[]}
        canRun={false}
        canUndo={true}
        canRedo={true}
        undoLabel="Move step"
        redoLabel="Rename step"
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Redo" })).toBeNull();

    // Editor with nothing to undo/redo: disabled with generic titles
    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={1}
        errors={[]}
        canRun={true}
        canUndo={false}
        canRedo={false}
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );
    const undoEmpty = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redoEmpty = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    expect(undoEmpty.disabled).toBe(true);
    expect(redoEmpty.disabled).toBe(true);
    expect(undoEmpty.getAttribute("title")).toBe("Undo");
    expect(redoEmpty.getAttribute("title")).toBe("Redo");

    // Editor with undo/redo available: enabled with action labels in title
    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={1}
        errors={[]}
        canRun={true}
        canUndo={true}
        canRedo={true}
        undoLabel="Move step"
        redoLabel="Rename step"
        onUndo={onUndo}
        onRedo={onRedo}
      />,
    );
    const undoReady = screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement;
    const redoReady = screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement;
    expect(undoReady.disabled).toBe(false);
    expect(redoReady.disabled).toBe(false);
    expect(undoReady.getAttribute("title")).toBe("Undo Move step");
    expect(redoReady.getAttribute("title")).toBe("Redo Rename step");
    fireEvent.click(undoReady);
    fireEvent.click(redoReady);
    expect(onUndo).toHaveBeenCalledTimes(1);
    expect(onRedo).toHaveBeenCalledTimes(1);

    // Run view: disabled
    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={1}
        errors={[]}
        canRun={true}
        activeRunId="run-1"
        canUndo={true}
        canRedo={true}
        undoLabel="Move step"
        redoLabel="Rename step"
      />,
    );
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(true);

    // Conflict: disabled
    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={1}
        errors={[]}
        canRun={true}
        autosaveStatus="conflict"
        canUndo={true}
        canRedo={true}
        undoLabel="Move step"
        redoLabel="Rename step"
      />,
    );
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(true);
  });
});
