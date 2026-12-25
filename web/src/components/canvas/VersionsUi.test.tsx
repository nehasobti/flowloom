import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ListWorkflowVersionsActionResult } from "@/app/w/workflow-actions";
import { buildEditorActions, type EditorActionContext } from "@/lib/canvas/command-registry";
import {
  formatFullDateTime,
  resolveInitialVersionNotice,
  type WorkflowNode,
  type WorkflowVersionDetail,
} from "@/lib/workflow-types";
import { CanvasTopBar } from "./CanvasTopBar";
import { DataPanel } from "./DataPanel";
import { RestoreVersionDialog } from "./RestoreVersionDialog";
import { StepSettingsPanel } from "./StepSettingsPanel";
import { VersionBanner } from "./VersionBanner";
import { VersionsDropdown } from "./VersionsDropdown";

afterEach(cleanup);

function makeCtx(overrides: Partial<EditorActionContext> = {}): EditorActionContext {
  return {
    isEditable: true,
    canRun: true,
    inRunView: false,
    inVersionView: false,
    hasTrigger: true,
    canStartRun: true,
    canPublish: true,
    publishDisabledReason: null,
    canUndo: true,
    canRedo: true,
    selectedNodeIds: ["n1"],
    selectedEdgeKeys: [],
    canDuplicateSelected: true,
    nodes: [
      {
        id: "n1",
        type: "set",
        name: "Tag",
        parameters: {},
        position: { x: 0, y: 0 },
      },
    ],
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
    onOpenVersions: vi.fn(),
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

describe("VersionsDropdown", () => {
  it("handles loading, empty, error with Retry, Live mark, and deduplicated Show older paging", async () => {
    const loadVersions = vi
      .fn<(before?: number | null) => Promise<ListWorkflowVersionsActionResult>>()
      .mockResolvedValueOnce({ ok: false, kind: "unavailable" })
      .mockResolvedValueOnce({ ok: true, data: { versions: [], nextBefore: null } })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          versions: [
            {
              versionNumber: 3,
              message: "Third release",
              publishedAt: "2026-12-25T10:00:00Z",
              publishedBy: { id: "u1", displayName: "Neha" },
              isLive: true,
            },
            {
              versionNumber: 2,
              message: "Second release",
              publishedAt: "2026-12-25T09:00:00Z",
              publishedBy: { id: "u1", displayName: "Neha" },
              isLive: false,
            },
          ],
          nextBefore: 2,
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        data: {
          versions: [
            // Overlap version 2 intentionally to verify client-side deduplication
            {
              versionNumber: 2,
              message: "Second release",
              publishedAt: "2026-12-25T09:00:00Z",
              publishedBy: { id: "u1", displayName: "Neha" },
              isLive: false,
            },
            {
              versionNumber: 1,
              message: "First release",
              publishedAt: "2026-12-25T08:00:00Z",
              publishedBy: { id: "u1", displayName: "Neha" },
              isLive: false,
            },
          ],
          nextBefore: null,
        },
      });

    const onSelectVersion = vi.fn();
    const { rerender } = render(
      <VersionsDropdown
        open={true}
        onOpenChange={vi.fn()}
        publishedInfo={null}
        activeVersionNumber={null}
        loadVersions={loadVersions}
        onSelectVersion={onSelectVersion}
      />,
    );

    // 1. Error state with Retry
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Couldn't load"));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    // 2. Empty state
    await waitFor(() =>
      expect(screen.getByText("No versions yet. Publish to create the first one.")).toBeTruthy(),
    );

    // 3. Re-open with versions & Live mark
    rerender(
      <VersionsDropdown
        open={true}
        onOpenChange={vi.fn()}
        publishedInfo={{
          versionNumber: 3,
          publishedAt: "2026-12-25T10:00:00Z",
          publishedBy: { id: "u1", displayName: "Neha" },
          hasUnpublishedChanges: false,
        }}
        activeVersionNumber={null}
        refreshKey={1}
        loadVersions={loadVersions}
        onSelectVersion={onSelectVersion}
      />,
    );

    await waitFor(() => expect(screen.getByText("Version 3")).toBeTruthy());
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.getByText("Version 2")).toBeTruthy();

    // 4. Show older loads page 2 without duplicating Version 2
    fireEvent.click(screen.getByRole("button", { name: "Show older" }));
    await waitFor(() => expect(screen.getByText("Version 1")).toBeTruthy());
    expect(screen.getAllByText("Version 2")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Show older" })).toBeNull();
  });
});

describe("VersionBanner and RestoreVersionDialog", () => {
  const sampleVersion: WorkflowVersionDetail = {
    versionNumber: 2,
    message: "Line 1\nLine 2",
    publishedAt: "2026-12-25T10:00:00Z",
    publishedBy: { id: "u1", displayName: "Neha" },
    isLive: true,
    graph: { nodes: [], edges: [] },
  };

  it("hides Restore for viewers, disables when draft is already the same, and preserves message text", () => {
    const { rerender } = render(
      <VersionBanner
        version={sampleVersion}
        canEdit={false}
        isSameAsDraft={false}
        onRestore={vi.fn()}
        onBackToDraft={vi.fn()}
      />,
    );
    expect(screen.getByText(/Version 2 · by Neha/)).toBeTruthy();
    expect(screen.getByText("Live")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore this version" })).toBeNull();

    rerender(
      <VersionBanner
        version={sampleVersion}
        canEdit={true}
        isSameAsDraft={true}
        onRestore={vi.fn()}
        onBackToDraft={vi.fn()}
      />,
    );
    const restoreBtn = screen.getByRole("button", {
      name: "Restore this version",
    }) as HTMLButtonElement;
    expect(restoreBtn.disabled).toBe(true);
    expect(restoreBtn.getAttribute("aria-description")).toBe("The draft is already the same");
    expect(restoreBtn.parentElement?.getAttribute("title")).toBe("The draft is already the same");
  });

  it("starts focus on Cancel, traps Tab/Shift+Tab, and prevents double-click restores", async () => {
    let resolveConfirm!: () => void;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    const onClose = vi.fn();

    render(
      <RestoreVersionDialog
        open={true}
        versionNumber={2}
        onClose={onClose}
        onConfirm={onConfirm}
      />,
    );

    const cancelBtn = screen.getByRole("button", { name: "Cancel" });
    const restoreBtn = screen.getByRole("button", { name: "Restore" });
    expect(document.activeElement).toBe(cancelBtn);

    fireEvent.keyDown(cancelBtn, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(restoreBtn);
    fireEvent.keyDown(restoreBtn, { key: "Tab" });
    expect(document.activeElement).toBe(cancelBtn);

    fireEvent.click(restoreBtn);
    fireEvent.click(restoreBtn);
    expect(onConfirm).toHaveBeenCalledTimes(1);

    resolveConfirm();
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});

describe("Read-only version view guards", () => {
  it("blocks all mutating/run/publish actions in command palette and top bar, and hides draft data in DataPanel", () => {
    const versionCtx = makeCtx({ inVersionView: true, isEditable: false });
    const actions = buildEditorActions(versionCtx);
    const groups = new Set(actions.map((a) => a.group));
    expect(groups).toEqual(new Set(["Go to step", "View", "Navigate", "Help"]));
    expect(actions.some((a) => a.id === "show-versions")).toBe(true);

    // Viewer also sees Show versions
    const viewerActions = buildEditorActions(makeCtx({ canRun: false, isEditable: false }));
    expect(viewerActions.some((a) => a.id === "show-versions")).toBe(true);

    // CanvasTopBar in version view hides Publish, Run, problems and disables Undo/Redo
    render(
      <CanvasTopBar
        workspaceSlug="acme"
        workflowName="Flow"
        activeVersionNumber={1}
        errors={[{ code: "CYCLE", nodeId: null, message: "Cycle" }]}
        canRun={true}
        canUndo={true}
        canRedo={true}
      />,
    );
    expect(screen.queryByRole("button", { name: "Publish" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Run" })).toBeNull();
    expect(screen.queryByText(/problem/)).toBeNull();
    expect((screen.getByRole("button", { name: "Undo" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Redo" }) as HTMLButtonElement).disabled).toBe(true);

    // DataPanel in versionReadOnly mode shows no Load last run and no insert buttons
    const setNode: WorkflowNode = {
      id: "s1",
      type: "set",
      name: "Tag",
      parameters: {},
      position: { x: 0, y: 0 },
    };
    render(
      <DataPanel
        node={setNode}
        editable={false}
        versionReadOnly={true}
        sampleRun={null}
        latestFinishedRunId="run-1"
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Data/ }));
    expect(screen.getByText("Step data is not shown when viewing a saved version.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Load last run" })).toBeNull();

    // StepSettingsPanel in versionReadOnly hides Test this step
    render(
      <StepSettingsPanel
        node={setNode}
        allNodes={[setNode]}
        editable={false}
        versionReadOnly={true}
        parameterSchema={{ note: null, fields: [] }}
        onClose={vi.fn()}
        onRename={vi.fn()}
        onUpdateParameters={vi.fn()}
        onRunStepTest={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Test this step" })).toBeNull();
  });

  it("distinguishes not-found from server errors in resolveInitialVersionNotice and formats readable date tooltips", () => {
    expect(resolveInitialVersionNotice(false, null, null)).toBeNull();
    expect(resolveInitialVersionNotice(true, 1, "ok")).toBeNull();
    expect(resolveInitialVersionNotice(true, null, null)).toBe(
      "Version not found. Showing the current draft.",
    );
    expect(resolveInitialVersionNotice(true, 999, "notFound")).toBe(
      "Version not found. Showing the current draft.",
    );
    expect(resolveInitialVersionNotice(true, 2, "unavailable")).toBe(
      "Couldn't load version. Showing the current draft.",
    );
    expect(resolveInitialVersionNotice(true, 2, "forbidden")).toBe(
      "Couldn't load version. Showing the current draft.",
    );

    const formatted = formatFullDateTime("2026-12-25T15:01:51.157751Z");
    expect(formatted).not.toContain("T15:01:51.157751Z");
    expect(formatted).toContain("2026");
    expect(formatFullDateTime("not-a-date")).toBe("not-a-date");
  });
});
