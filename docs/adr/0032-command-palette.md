# ADR 0032: Command Palette, Keyboard Shortcuts, and Shared Registry

## Status

Accepted

## Context

Phase 5 ("Editor complete") requires a `Ctrl+K` / `⌘K` command palette that searches and runs every editor action, plus a `?` keyboard shortcuts dialog. Previously, keyboard shortcuts were hardcoded in `WorkflowCanvasView.tsx` and theme state lived inside `ThemeToggle.tsx`.

## Decision

1. **Single pure-TypeScript command registry (`web/src/lib/canvas/command-registry.ts`)**
   - `buildEditorActions(ctx)` defines every editor action (`EditorAction { id, title, group, shortcut?, enabled(ctx), run(ctx) }`) without any React or DOM access.
   - The command palette (`CommandPalette.tsx`), the shortcuts dialog (`ShortcutsDialog.tsx`), and the single `keydown` listener in `WorkflowCanvasView.tsx` all read this one registry so shortcut definitions, key matching, and display labels can never drift.
   - Every mutating action delegates to existing canvas handlers (`handleAddStep`, `handleUndo`, `handleDuplicateNode`, etc.) and therefore flows through command-pattern undo/redo and draft autosave.

2. **Shared search ranking and theme store**
   - `web/src/lib/search-rank.ts` (`rankByLabel`) extracts the prefix-first, contains-second ranking from `expression-suggest.ts` so expression suggestions and the command palette share one ranking implementation.
   - `web/src/lib/theme-preference.ts` extracts read/save/apply/subscribe logic from `ThemeToggle.tsx` using `useSyncExternalStore`, keeping `ThemeToggle` and the command palette's `Theme: Light / Dark / System` actions in sync without a reload.

3. **Keyboard, focus, ordering, and navigation safety**
   - `Ctrl/Cmd+K` works everywhere in the editor (including inside inputs) and always prevents default. Repeated `keydown` events (`event.repeat`) are ignored for `Ctrl/Cmd+K` and `?` so holding a key never toggles/flashes a modal, while undo and redo continue to repeat. All other shortcuts stay disabled inside editable targets (`isEditableFocusTarget`) and while either modal dialog is open.
   - Modal dialogs (`CommandPalette`, `ShortcutsDialog`) sit at `z-index: var(--z-modal)` above floating canvas controls, handle `Escape` and `Tab` in the capture phase with `stopImmediatePropagation()` so one `Escape` press closes only the active modal, stop `mousedown` propagation to document outside-click listeners so popovers behind them stay open, and keep focus inside the dialog after any click on non-interactive headings or disabled rows without blocking scrollbar drag.
   - Opening `ShortcutsDialog` from `CommandPalette` preserves the pre-palette focus target so closing `ShortcutsDialog` returns focus there.
   - `"Open <step>"` moves focus once (consuming the one-shot focus request) to the settings panel's `Name` input (or Close button when disabled/viewer), or to the step's button in `RunResultsPanel` in run view, so subsequent mouse clicks, remounts, or run polls never steal focus.
   - When the palette search query is non-empty, action groups are ordered by best match (groups with a prefix match before groups with only contains matches, keeping fixed group order on ties and when empty).
   - `+` and `?` match by typed character so shifted keyboard layouts work consistently. Platform modifier display (`Ctrl` vs `⌘`) uses `useSyncExternalStore` with a `"Ctrl"` server snapshot to prevent hydration warnings.
   - `Go to Workflows` and `Go to Members` flush pending draft autosave before navigating; if saving fails, navigation is cancelled and a canvas notice is shown.
   - Viewers and run view omit mutating and run actions, showing only `Go to step`, `View`, `Navigate`, and `Help`.

## Consequences

- Adding a new editor command or shortcut in future tasks requires updating only `command-registry.ts` and passing its handler in `EditorActionContext`.
- No new npm package and no backend changes are required.
