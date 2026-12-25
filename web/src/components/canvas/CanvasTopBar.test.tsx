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
    expect(screen.getByText("Not published")).toBeTruthy();
    expect(screen.queryByText("v2")).toBeNull();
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

  it("shows publish badge states for editors and viewers and hides Publish button for viewers and run view", () => {
    const publishedLive = {
      versionNumber: 3,
      publishedAt: "2026-12-25T10:00:00Z",
      publishedBy: { id: "u1", displayName: "Alice" },
      hasUnpublishedChanges: false,
    };
    const publishedDirty = {
      ...publishedLive,
      hasUnpublishedChanges: true,
    };

    const { rerender } = render(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={7}
        publishedInfo={null}
        errors={[]}
        canRun={false}
      />,
    );
    expect(screen.getByText("Not published")).toBeTruthy();
    expect(screen.queryByText("v7")).toBeNull();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={7}
        publishedInfo={publishedLive}
        errors={[]}
        canRun={false}
      />,
    );
    expect(screen.getByText("Version 3 live")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        revision={7}
        publishedInfo={publishedDirty}
        errors={[]}
        canRun={true}
        activeRunId="run-1"
      />,
    );
    const changedBadge = screen.getByTitle("Version 3 live · Unpublished changes");
    expect(changedBadge.textContent).toBe("Version 3 live · Unpublished changes");
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
  });

  it("disables Publish button with tooltip and aria-description for every disabled reason", () => {
    const onOpenPublish = vi.fn();
    const publishedLive = {
      versionNumber: 1,
      publishedAt: "2026-12-25T10:00:00Z",
      publishedBy: { id: "u1", displayName: "Alice" },
      hasUnpublishedChanges: false,
    };

    const { rerender } = render(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        publishedInfo={null}
        errors={[{ code: "CYCLE", nodeId: null, message: "Cycle" }]}
        canRun={true}
        hasTrigger={true}
        onOpenPublishDialog={onOpenPublish}
      />,
    );
    let btn = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-description")).toBe("Fix 1 problem first");
    expect(btn.parentElement?.getAttribute("title")).toBe("Fix 1 problem first");

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        publishedInfo={null}
        errors={[]}
        canRun={true}
        hasTrigger={false}
        onOpenPublishDialog={onOpenPublish}
      />,
    );
    btn = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-description")).toBe("Add a trigger first");
    expect(btn.parentElement?.getAttribute("title")).toBe("Add a trigger first");

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        publishedInfo={publishedLive}
        errors={[]}
        canRun={true}
        hasTrigger={true}
        onOpenPublishDialog={onOpenPublish}
      />,
    );
    btn = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-description")).toBe("No changes to publish");
    expect(btn.parentElement?.getAttribute("title")).toBe("No changes to publish");

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        publishedInfo={null}
        errors={[]}
        canRun={true}
        hasTrigger={true}
        autosaveStatus="conflict"
        onOpenPublishDialog={onOpenPublish}
      />,
    );
    btn = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-description")).toBe("Edited elsewhere – Reload");

    rerender(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        publishedInfo={{ ...publishedLive, hasUnpublishedChanges: true }}
        errors={[]}
        canRun={true}
        hasTrigger={true}
        onOpenPublishDialog={onOpenPublish}
      />,
    );
    btn = screen.getByRole("button", { name: "Publish" }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute("aria-description")).toBeNull();
    fireEvent.click(btn);
    expect(onOpenPublish).toHaveBeenCalledTimes(1);
  });
});
