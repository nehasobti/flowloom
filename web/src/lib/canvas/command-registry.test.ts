import { describe, expect, it, vi } from "vitest";
import {
  buildEditorActions,
  findMatchingAction,
  formatShortcutCombos,
  type EditorActionContext,
  type KeyboardEventLike,
} from "@/lib/canvas/command-registry";
import type { NodeTypeDescriptor } from "@/lib/node-types";
import type { WorkflowNode } from "@/lib/workflow-types";

const SAMPLE_NODE_TYPES: NodeTypeDescriptor[] = [
  {
    type: "manualTrigger",
    version: 1,
    label: "Manual trigger",
    defaultName: "Manual trigger",
    description: "Run this workflow on demand",
    group: "triggers",
    icon: "manualTrigger",
    trigger: true,
    inputs: 0,
    outputs: ["main"],
  },
  {
    type: "httpRequest",
    version: 1,
    label: "HTTP request",
    defaultName: "HTTP request",
    description: "Call an external HTTP endpoint",
    group: "actions",
    icon: "httpRequest",
    trigger: false,
    inputs: 1,
    outputs: ["main"],
  },
];

const SAMPLE_NODES: WorkflowNode[] = [
  {
    id: "n1",
    type: "manualTrigger",
    name: "Start",
    parameters: {},
    position: { x: 0, y: 0 },
  },
  {
    id: "n2",
    type: "set",
    name: "Prepare",
    parameters: {},
    position: { x: 300, y: 0 },
  },
  {
    id: "n3",
    type: "set",
    name: "Prepare",
    parameters: {},
    position: { x: 600, y: 0 },
  },
];

function makeCtx(overrides: Partial<EditorActionContext> = {}): EditorActionContext {
  return {
    isEditable: true,
    canRun: true,
    inRunView: false,
    hasTrigger: true,
    canStartRun: true,
    canUndo: true,
    canRedo: false,
    selectedNodeIds: ["n2"],
    selectedEdgeKeys: [],
    canDuplicateSelected: true,
    nodes: SAMPLE_NODES,
    nodeTypes: SAMPLE_NODE_TYPES,
    onAddStep: vi.fn(),
    onOpenAddStep: vi.fn(),
    onOpenStep: vi.fn(),
    onUndo: vi.fn(),
    onRedo: vi.fn(),
    onDuplicateNode: vi.fn(),
    onDeleteSelection: vi.fn(),
    onOpenRunPopover: vi.fn(),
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

function keyEvent(partial: Partial<KeyboardEventLike> & { key: string }): KeyboardEventLike {
  return {
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false,
    ...partial,
  };
}

describe("command-registry", () => {
  it("enforces editor, viewer, and run-view visibility and enabled rules", () => {
    const editorCtx = makeCtx();
    const editorActions = buildEditorActions(editorCtx);
    const byId = new Map(editorActions.map((a) => [a.id, a]));

    // Trigger disabled when workflow already has a trigger; action enabled
    expect(byId.get("add-step:manualTrigger")?.enabled(editorCtx)).toBe(false);
    expect(byId.get("add-step:httpRequest")?.enabled(editorCtx)).toBe(true);
    expect(byId.get("undo")?.enabled(editorCtx)).toBe(true);
    expect(byId.get("redo")?.enabled(editorCtx)).toBe(false);
    expect(byId.get("duplicate-step")?.enabled(editorCtx)).toBe(true);
    expect(byId.get("run-workflow")?.enabled(editorCtx)).toBe(true);

    // Duplicate steps with the same name have distinct rows and open their own nodeId
    const openPrepareRows = editorActions.filter((a) => a.title === "Open Prepare");
    expect(openPrepareRows).toHaveLength(2);
    openPrepareRows[0]!.run(editorCtx);
    openPrepareRows[1]!.run(editorCtx);
    expect(editorCtx.onOpenStep).toHaveBeenNthCalledWith(1, "n2");
    expect(editorCtx.onOpenStep).toHaveBeenNthCalledWith(2, "n3");

    // Viewer sees no Add step, Edit, or Run actions
    const viewerCtx = makeCtx({ canRun: false, isEditable: false, canStartRun: false });
    const viewerGroups = new Set(buildEditorActions(viewerCtx).map((a) => a.group));
    expect(viewerGroups).toEqual(new Set(["Go to step", "View", "Navigate", "Help"]));

    // Run view sees only Go to step, View, Navigate, and Help
    const runCtx = makeCtx({ inRunView: true, isEditable: false });
    const runGroups = new Set(buildEditorActions(runCtx).map((a) => a.group));
    expect(runGroups).toEqual(new Set(["Go to step", "View", "Navigate", "Help"]));
  });

  it("matches shortcuts on Windows and Mac and respects focus/panel guards", () => {
    const ctx = makeCtx();
    const actions = buildEditorActions(ctx);
    const baseOpts = {
      isMac: false,
      inEditable: false,
      canvasHasFocus: true,
      addStepOpen: false,
      paletteOpen: false,
      shortcutsOpen: false,
    };

    // Windows Ctrl+K works even inside inputs
    expect(
      findMatchingAction(actions, keyEvent({ key: "k", ctrlKey: true }), {
        ...baseOpts,
        inEditable: true,
      })?.id,
    ).toBe("open-command-palette");

    // Mac Cmd+K matches on Mac, not Ctrl+K
    expect(
      findMatchingAction(actions, keyEvent({ key: "k", metaKey: true }), {
        ...baseOpts,
        isMac: true,
      })?.id,
    ).toBe("open-command-palette");
    expect(
      findMatchingAction(actions, keyEvent({ key: "k", ctrlKey: true }), {
        ...baseOpts,
        isMac: true,
      }),
    ).toBeNull();

    // "+" and "?" match with Shift pressed
    expect(findMatchingAction(actions, keyEvent({ key: "+", shiftKey: true }), baseOpts)?.id).toBe(
      "zoom-in",
    );
    expect(findMatchingAction(actions, keyEvent({ key: "?", shiftKey: true }), baseOpts)?.id).toBe(
      "show-shortcuts",
    );
    expect(
      findMatchingAction(actions, keyEvent({ key: "?", shiftKey: true }), {
        ...baseOpts,
        inEditable: true,
      }),
    ).toBeNull();

    // Delete blocked while Add step panel is open or palette is open
    expect(
      findMatchingAction(actions, keyEvent({ key: "Delete" }), { ...baseOpts, addStepOpen: true }),
    ).toBeNull();
    expect(
      findMatchingAction(actions, keyEvent({ key: "Delete" }), { ...baseOpts, paletteOpen: true }),
    ).toBeNull();

    // Tab requires canvas focus
    expect(
      findMatchingAction(actions, keyEvent({ key: "Tab" }), { ...baseOpts, canvasHasFocus: false }),
    ).toBeNull();
    expect(findMatchingAction(actions, keyEvent({ key: "Tab" }), baseOpts)?.id).toBe(
      "open-step-list",
    );

    // Formatting uses Ctrl on Win/Linux and ⌘ on Mac
    const paletteShortcut = actions.find((a) => a.id === "open-command-palette")!.shortcut!;
    expect(formatShortcutCombos(paletteShortcut, false)).toEqual([["Ctrl", "K"]]);
    expect(formatShortcutCombos(paletteShortcut, true)).toEqual([["⌘", "K"]]);

    // Repeated Ctrl+K and "?" are ignored, while Undo and Redo still repeat
    expect(
      findMatchingAction(actions, keyEvent({ key: "k", ctrlKey: true, repeat: true }), baseOpts),
    ).toBeNull();
    expect(
      findMatchingAction(actions, keyEvent({ key: "k", ctrlKey: true, repeat: true }), {
        ...baseOpts,
        paletteOpen: true,
      }),
    ).toBeNull();
    expect(
      findMatchingAction(actions, keyEvent({ key: "?", shiftKey: true, repeat: true }), baseOpts),
    ).toBeNull();
    expect(
      findMatchingAction(actions, keyEvent({ key: "z", ctrlKey: true, repeat: true }), baseOpts)
        ?.id,
    ).toBe("undo");
    expect(
      findMatchingAction(actions, keyEvent({ key: "y", ctrlKey: true, repeat: true }), baseOpts)
        ?.id,
    ).toBe("redo");
  });

  it("ensures no two actions share a shortcut combo", () => {
    const actions = buildEditorActions(makeCtx());
    const seen = new Set<string>();
    for (const action of actions) {
      if (!action.shortcut) {
        continue;
      }
      for (const combo of action.shortcut.combos) {
        const sig = `${combo.mod ? "mod+" : ""}${combo.shift ? "shift+" : ""}${combo.key.toLowerCase()}`;
        expect(seen.has(sig), `Duplicate shortcut ${sig} on ${action.id}`).toBe(false);
        seen.add(sig);
      }
    }
  });
});
