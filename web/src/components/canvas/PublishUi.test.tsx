import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildEditorActions, type EditorActionContext } from "@/lib/canvas/command-registry";
import type { WorkflowNode } from "@/lib/workflow-types";
import { WorkflowsView } from "@/components/WorkflowsView";
import { CommandPalette } from "./CommandPalette";
import { RunsDropdown } from "./RunsDropdown";
import { StepSettingsPanel } from "./StepSettingsPanel";

afterEach(cleanup);

function makePaletteCtx(overrides: Partial<EditorActionContext> = {}): EditorActionContext {
  return {
    isEditable: true,
    canRun: true,
    inRunView: false,
    hasTrigger: true,
    canStartRun: true,
    canPublish: true,
    publishDisabledReason: null,
    canUndo: false,
    canRedo: false,
    selectedNodeIds: [],
    selectedEdgeKeys: [],
    canDuplicateSelected: false,
    nodes: [],
    nodeTypes: [],
    onAddStep: vi.fn(),
    onOpenAddStep: vi.fn(),
    onOpenStep: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onDuplicateNode: vi.fn(),
    onDeleteSelection: vi.fn(),
    onOpenRunPopover: vi.fn(),
    onOpenPublishDialog: vi.fn(),
    onFitView: vi.fn(),
    onZoomIn: vi.fn(),
    onZoomOut: vi.fn(),
    onSetTheme: vi.fn(),
    onNavigateWorkflows: vi.fn(),
    onNavigateMembers: vi.fn(),
    onOpenShortcuts: vi.fn(),
    onToggleCommandPalette: vi.fn(),
    ...overrides,
  };
}

describe("Publish UI surfaces", () => {
  it("shows Publish in command palette with disabled reason, and hides it for viewers", () => {
    const disabledCtx = makePaletteCtx({
      canPublish: false,
      publishDisabledReason: "No changes to publish",
    });
    const actions = buildEditorActions(disabledCtx);
    const { rerender } = render(
      <CommandPalette
        open={true}
        actions={actions}
        context={disabledCtx}
        isMac={false}
        onClose={vi.fn()}
      />,
    );

    const publishOption = screen.getByRole("option", { name: /Publish/ });
    expect(publishOption.getAttribute("aria-disabled")).toBe("true");
    expect(publishOption.getAttribute("title")).toBe("No changes to publish");
    expect(publishOption.getAttribute("aria-describedby")).toBeTruthy();
    expect(screen.getByText("No changes to publish")).toBeTruthy();

    const viewerCtx = makePaletteCtx({ canRun: false, isEditable: false, canPublish: false });
    rerender(
      <CommandPalette
        open={true}
        actions={buildEditorActions(viewerCtx)}
        context={viewerCtx}
        isMac={false}
        onClose={vi.fn()}
      />,
    );
    expect(screen.queryByRole("option", { name: /Publish/ })).toBeNull();
  });

  it("shows Version N for live runs and Draft for draft runs in RunsDropdown", () => {
    render(
      <RunsDropdown
        runs={[
          {
            id: "r1",
            status: "succeeded",
            createdAt: "2026-12-25T10:00:00Z",
            startedAt: "2026-12-25T10:00:00Z",
            finishedAt: "2026-12-25T10:00:01Z",
            versionNumber: 3,
          },
          {
            id: "r2",
            status: "succeeded",
            createdAt: "2026-12-25T09:59:00Z",
            startedAt: "2026-12-25T09:59:00Z",
            finishedAt: "2026-12-25T09:59:01Z",
            versionNumber: null,
          },
        ]}
        activeRunId={null}
        onSelectRun={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Runs/ }));
    expect(screen.getByText("Version 3")).toBeTruthy();
    expect(screen.getByText("Draft")).toBeTruthy();
  });

  it("shows publish status on each row of WorkflowsView", () => {
    render(
      <WorkflowsView
        workspaceId="ws-1"
        workspaceSlug="acme"
        role="owner"
        workflows={[
          {
            id: "wf-1",
            name: "Lead intake",
            updatedAt: "2026-12-25T10:00:00Z",
            publishedVersionNumber: 3,
          },
          {
            id: "wf-2",
            name: "Draft flow",
            updatedAt: "2026-12-25T10:00:00Z",
            publishedVersionNumber: null,
          },
        ]}
        createAction={vi.fn()}
      />,
    );

    expect(screen.getByText("Version 3 live")).toBeTruthy();
    expect(screen.getByText("Not published")).toBeTruthy();
  });

  it("shows publish hint in Webhook settings when unpublished or webhook step not in published version", () => {
    const hookNode: WorkflowNode = {
      id: "hook-1",
      type: "webhookTrigger",
      name: "Webhook",
      parameters: {},
      position: { x: 0, y: 0 },
    };

    const { rerender } = render(
      <StepSettingsPanel
        node={hookNode}
        allNodes={[hookNode]}
        editable={true}
        parameterSchema={{ note: null, fields: [] }}
        publishedInfo={null}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(screen.getByText("Publish the workflow to make this address work.")).toBeTruthy();

    // Published, but hook-1 is not in webhookNodeIds
    rerender(
      <StepSettingsPanel
        node={hookNode}
        allNodes={[hookNode]}
        editable={true}
        parameterSchema={{ note: null, fields: [] }}
        publishedInfo={{
          versionNumber: 1,
          publishedAt: "2026-12-25T10:00:00Z",
          publishedBy: { id: "u1", displayName: "Alice" },
          hasUnpublishedChanges: true,
          webhookNodeIds: ["other-hook"],
        }}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(screen.getByText("Publish the workflow to make this address work.")).toBeTruthy();

    // Published and hook-1 IS in webhookNodeIds
    rerender(
      <StepSettingsPanel
        node={hookNode}
        allNodes={[hookNode]}
        editable={true}
        parameterSchema={{ note: null, fields: [] }}
        publishedInfo={{
          versionNumber: 2,
          publishedAt: "2026-12-25T10:00:00Z",
          publishedBy: { id: "u1", displayName: "Alice" },
          hasUnpublishedChanges: false,
          webhookNodeIds: ["hook-1"],
        }}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
      />,
    );
    expect(screen.queryByText("Publish the workflow to make this address work.")).toBeNull();
  });
});
