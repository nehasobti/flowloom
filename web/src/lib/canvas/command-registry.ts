import type { NodeTypeDescriptor } from "@/lib/node-types";
import type { ThemePreference } from "@/lib/theme-script";
import type { WorkflowNode, WorkflowNodeType } from "@/lib/workflow-types";

export type EditorActionGroup =
  "Add step" | "Go to step" | "Edit" | "Run" | "View" | "Navigate" | "Help";

export const EDITOR_ACTION_GROUPS: readonly EditorActionGroup[] = [
  "Add step",
  "Go to step",
  "Edit",
  "Run",
  "View",
  "Navigate",
  "Help",
];

export interface KeyCombo {
  readonly key: string;
  readonly mod?: boolean;
  readonly shift?: boolean;
  readonly matchTypedChar?: boolean;
  readonly requireCanvasFocus?: boolean;
  readonly displayKeys: readonly string[];
}

export interface EditorShortcut {
  readonly combos: readonly KeyCombo[];
  readonly allowInEditable?: boolean;
  readonly blockWhenAddStepOpen?: boolean;
  readonly ignoreRepeat?: boolean;
}

export interface EditorActionContext {
  readonly isEditable: boolean;
  readonly canRun: boolean;
  readonly inRunView: boolean;
  readonly inVersionView?: boolean;
  readonly hasTrigger: boolean;
  readonly canStartRun: boolean;
  readonly canPublish?: boolean;
  readonly publishDisabledReason?: string | null;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly selectedNodeIds: readonly string[];
  readonly selectedEdgeKeys: readonly string[];
  readonly canDuplicateSelected: boolean;
  readonly nodes: readonly WorkflowNode[];
  readonly nodeTypes: readonly NodeTypeDescriptor[] | null;

  readonly onAddStep: (type: WorkflowNodeType) => void;
  readonly onOpenAddStep: () => void;
  readonly onOpenStep: (nodeId: string) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onDuplicateNode: (nodeId: string) => void;
  readonly onDeleteSelection: () => void;
  readonly onOpenRunPopover: () => void;
  readonly onOpenPublishDialog?: () => void;
  readonly onOpenVersions?: () => void;
  readonly onFitView: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onSetTheme: (theme: ThemePreference) => void;
  readonly onNavigateWorkflows: () => void;
  readonly onNavigateMembers: () => void;
  readonly onOpenShortcuts: () => void;
  readonly onToggleCommandPalette: () => void;
}

export interface EditorAction {
  readonly id: string;
  readonly title: string;
  readonly group: EditorActionGroup;
  readonly shortcut?: EditorShortcut;
  readonly managesFocus?: boolean;
  enabled(ctx: EditorActionContext): boolean;
  disabledReason?(ctx: EditorActionContext): string | null;
  run(ctx: EditorActionContext): void;
}

export interface KeyboardEventLike {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly repeat?: boolean;
}

export interface MatchShortcutOptions {
  readonly isMac: boolean;
  readonly inEditable: boolean;
  readonly canvasHasFocus: boolean;
  readonly addStepOpen: boolean;
  readonly paletteOpen: boolean;
  readonly shortcutsOpen: boolean;
}

export interface EditorActionBuildInput {
  readonly canRun: boolean;
  readonly inRunView: boolean;
  readonly inVersionView?: boolean;
  readonly nodes: readonly WorkflowNode[];
  readonly nodeTypes: readonly NodeTypeDescriptor[] | null;
}

export function buildEditorActions(ctx: EditorActionBuildInput): EditorAction[] {
  const actions: EditorAction[] = [];
  const showEditorActions = ctx.canRun && !ctx.inRunView && !ctx.inVersionView;

  if (showEditorActions) {
    for (const desc of ctx.nodeTypes ?? []) {
      actions.push({
        id: `add-step:${desc.type}`,
        title: `Add ${desc.label}`,
        group: "Add step",
        enabled: (c) => c.isEditable && !(desc.trigger && c.hasTrigger),
        run: (c) => c.onAddStep(desc.type),
      });
    }

    actions.push({
      id: "open-step-list",
      title: "Open step list",
      group: "Add step",
      managesFocus: true,
      shortcut: {
        combos: [
          { key: "/", matchTypedChar: true, displayKeys: ["/"] },
          { key: "Tab", requireCanvasFocus: true, displayKeys: ["Tab"] },
        ],
      },
      enabled: (c) => c.isEditable,
      run: (c) => c.onOpenAddStep(),
    });
  }

  for (const node of ctx.nodes) {
    actions.push({
      id: `open-step:${node.id}`,
      title: `Open ${node.name}`,
      group: "Go to step",
      managesFocus: true,
      enabled: () => true,
      run: (c) => c.onOpenStep(node.id),
    });
  }

  if (showEditorActions) {
    actions.push(
      {
        id: "undo",
        title: "Undo",
        group: "Edit",
        shortcut: {
          combos: [{ key: "z", mod: true, displayKeys: ["Mod", "Z"] }],
        },
        enabled: (c) => c.isEditable && c.canUndo,
        run: (c) => c.onUndo(),
      },
      {
        id: "redo",
        title: "Redo",
        group: "Edit",
        shortcut: {
          combos: [
            { key: "z", mod: true, shift: true, displayKeys: ["Mod", "Shift", "Z"] },
            { key: "y", mod: true, displayKeys: ["Mod", "Y"] },
          ],
        },
        enabled: (c) => c.isEditable && c.canRedo,
        run: (c) => c.onRedo(),
      },
      {
        id: "duplicate-step",
        title: "Duplicate selected step",
        group: "Edit",
        shortcut: {
          combos: [{ key: "d", mod: true, displayKeys: ["Mod", "D"] }],
        },
        enabled: (c) => c.isEditable && c.canDuplicateSelected,
        run: (c) => {
          const id = c.selectedNodeIds[0];
          if (id) {
            c.onDuplicateNode(id);
          }
        },
      },
      {
        id: "delete-selected",
        title: "Delete selected",
        group: "Edit",
        shortcut: {
          blockWhenAddStepOpen: true,
          combos: [
            { key: "Delete", displayKeys: ["Delete"] },
            { key: "Backspace", displayKeys: ["Backspace"] },
          ],
        },
        enabled: (c) =>
          c.isEditable && (c.selectedNodeIds.length > 0 || c.selectedEdgeKeys.length > 0),
        run: (c) => c.onDeleteSelection(),
      },
      {
        id: "run-workflow",
        title: "Run workflow",
        group: "Run",
        managesFocus: true,
        shortcut: {
          combos: [{ key: "Enter", mod: true, displayKeys: ["Mod", "Enter"] }],
        },
        enabled: (c) => c.canStartRun,
        run: (c) => c.onOpenRunPopover(),
      },
      {
        id: "publish-workflow",
        title: "Publish",
        group: "Run",
        managesFocus: true,
        enabled: (c) => Boolean(c.canPublish),
        disabledReason: (c) => (c.canPublish ? null : (c.publishDisabledReason ?? null)),
        run: (c) => c.onOpenPublishDialog?.(),
      },
    );
  }

  actions.push(
    {
      id: "show-versions",
      title: "Show versions",
      group: "View",
      managesFocus: true,
      enabled: () => true,
      run: (c) => c.onOpenVersions?.(),
    },
    {
      id: "fit-view",
      title: "Fit to screen",
      group: "View",
      shortcut: {
        combos: [{ key: "0", displayKeys: ["0"] }],
      },
      enabled: () => true,
      run: (c) => c.onFitView(),
    },
    {
      id: "zoom-in",
      title: "Zoom in",
      group: "View",
      shortcut: {
        combos: [{ key: "+", matchTypedChar: true, displayKeys: ["+"] }],
      },
      enabled: () => true,
      run: (c) => c.onZoomIn(),
    },
    {
      id: "zoom-out",
      title: "Zoom out",
      group: "View",
      shortcut: {
        combos: [{ key: "-", matchTypedChar: true, displayKeys: ["-"] }],
      },
      enabled: () => true,
      run: (c) => c.onZoomOut(),
    },
    {
      id: "theme-light",
      title: "Theme: Light",
      group: "View",
      enabled: () => true,
      run: (c) => c.onSetTheme("light"),
    },
    {
      id: "theme-dark",
      title: "Theme: Dark",
      group: "View",
      enabled: () => true,
      run: (c) => c.onSetTheme("dark"),
    },
    {
      id: "theme-system",
      title: "Theme: System",
      group: "View",
      enabled: () => true,
      run: (c) => c.onSetTheme("system"),
    },
    {
      id: "go-workflows",
      title: "Go to Workflows",
      group: "Navigate",
      enabled: () => true,
      run: (c) => c.onNavigateWorkflows(),
    },
    {
      id: "go-members",
      title: "Go to Members",
      group: "Navigate",
      enabled: () => true,
      run: (c) => c.onNavigateMembers(),
    },
    {
      id: "show-shortcuts",
      title: "Show shortcuts",
      group: "Help",
      managesFocus: true,
      shortcut: {
        ignoreRepeat: true,
        combos: [{ key: "?", matchTypedChar: true, displayKeys: ["?"] }],
      },
      enabled: () => true,
      run: (c) => c.onOpenShortcuts(),
    },
    {
      id: "open-command-palette",
      title: "Open command palette",
      group: "Help",
      managesFocus: true,
      shortcut: {
        allowInEditable: true,
        ignoreRepeat: true,
        combos: [{ key: "k", mod: true, displayKeys: ["Mod", "K"] }],
      },
      enabled: () => true,
      run: (c) => c.onToggleCommandPalette(),
    },
  );

  return actions;
}

export function matchesKeyCombo(
  event: KeyboardEventLike,
  combo: KeyCombo,
  isMac: boolean,
): boolean {
  if (combo.mod) {
    const primary = isMac ? event.metaKey : event.ctrlKey;
    const secondary = isMac ? event.ctrlKey : event.metaKey;
    if (!primary || secondary || event.altKey) {
      return false;
    }
    if (Boolean(combo.shift) !== event.shiftKey) {
      return false;
    }
    return event.key.toLowerCase() === combo.key.toLowerCase();
  }

  if (event.ctrlKey || event.metaKey || event.altKey) {
    return false;
  }

  if (combo.matchTypedChar) {
    return event.key === combo.key;
  }

  if (Boolean(combo.shift) !== event.shiftKey) {
    return false;
  }
  return event.key.toLowerCase() === combo.key.toLowerCase();
}

export function findMatchingAction(
  actions: readonly EditorAction[],
  event: KeyboardEventLike,
  options: MatchShortcutOptions,
): EditorAction | null {
  if (options.shortcutsOpen) {
    return null;
  }

  for (const action of actions) {
    const shortcut = action.shortcut;
    if (!shortcut) {
      continue;
    }
    if (event.repeat && shortcut.ignoreRepeat) {
      continue;
    }
    if (options.paletteOpen && !shortcut.allowInEditable) {
      continue;
    }
    if (options.inEditable && !shortcut.allowInEditable) {
      continue;
    }
    if (options.addStepOpen && shortcut.blockWhenAddStepOpen) {
      continue;
    }
    for (const combo of shortcut.combos) {
      if (combo.requireCanvasFocus && !options.canvasHasFocus) {
        continue;
      }
      if (matchesKeyCombo(event, combo, options.isMac)) {
        return action;
      }
    }
  }

  return null;
}

export function formatDisplayKey(token: string, isMac: boolean): string {
  if (token === "Mod") {
    return isMac ? "⌘" : "Ctrl";
  }
  if (token === "Shift") {
    return isMac ? "⇧" : "Shift";
  }
  if (token === "Enter") {
    return isMac ? "↵" : "Enter";
  }
  return token;
}

export function formatShortcutCombos(shortcut: EditorShortcut, isMac: boolean): string[][] {
  return shortcut.combos.map((combo) =>
    combo.displayKeys.map((token) => formatDisplayKey(token, isMac)),
  );
}
