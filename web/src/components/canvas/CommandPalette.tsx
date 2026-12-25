"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  EDITOR_ACTION_GROUPS,
  formatShortcutCombos,
  type EditorAction,
  type EditorActionContext,
  type EditorActionGroup,
} from "@/lib/canvas/command-registry";
import { rankByLabel } from "@/lib/search-rank";
import styles from "./WorkflowCanvas.module.css";

export interface CommandPaletteProps {
  open: boolean;
  actions: readonly EditorAction[];
  context: EditorActionContext;
  isMac: boolean;
  onClose: (options?: { restoreFocus?: boolean }) => void;
}

interface GroupedActions {
  group: EditorActionGroup;
  items: Array<{ action: EditorAction; enabled: boolean }>;
}

function CommandPaletteBody({
  actions,
  context,
  isMac,
  onClose,
}: Omit<CommandPaletteProps, "open">) {
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const keyboardNavRef = useRef(false);
  const listboxId = useId();
  const baseId = useId();

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose({ restoreFocus: true });
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => document.removeEventListener("keydown", handleDocumentKeyDown, true);
  }, [onClose]);

  const grouped = useMemo<GroupedActions[]>(() => {
    const normalized = query.trim().toLowerCase();
    const ranked = rankByLabel(actions, query, (action) => action.title);
    const byGroup = new Map<EditorActionGroup, Array<{ action: EditorAction; enabled: boolean }>>();
    for (const action of ranked) {
      const list = byGroup.get(action.group) ?? [];
      list.push({ action, enabled: action.enabled(context) });
      byGroup.set(action.group, list);
    }
    const result: GroupedActions[] = [];
    for (const group of EDITOR_ACTION_GROUPS) {
      const items = byGroup.get(group);
      if (items && items.length > 0) {
        result.push({ group, items });
      }
    }
    if (normalized.length > 0) {
      result.sort((a, b) => {
        const aBest = a.items.some((entry) =>
          entry.action.title.toLowerCase().startsWith(normalized),
        )
          ? 0
          : 1;
        const bBest = b.items.some((entry) =>
          entry.action.title.toLowerCase().startsWith(normalized),
        )
          ? 0
          : 1;
        if (aBest !== bBest) {
          return aBest - bBest;
        }
        return EDITOR_ACTION_GROUPS.indexOf(a.group) - EDITOR_ACTION_GROUPS.indexOf(b.group);
      });
    }
    return result;
  }, [actions, context, query]);

  const enabledItems = useMemo(() => {
    const list: EditorAction[] = [];
    for (const section of grouped) {
      for (const entry of section.items) {
        if (entry.enabled) {
          list.push(entry.action);
        }
      }
    }
    return list;
  }, [grouped]);

  const resolvedActiveId = useMemo(() => {
    if (enabledItems.length === 0) {
      return null;
    }
    if (activeId && enabledItems.some((item) => item.id === activeId)) {
      return activeId;
    }
    return enabledItems[0]!.id;
  }, [activeId, enabledItems]);

  const optionDomId = (id: string) => `${baseId}-opt-${id.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
  const activeOptionDomId = resolvedActiveId ? optionDomId(resolvedActiveId) : undefined;

  useEffect(() => {
    if (!activeOptionDomId || !keyboardNavRef.current) {
      return;
    }
    keyboardNavRef.current = false;
    const el = document.getElementById(activeOptionDomId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "nearest" });
    }
  }, [activeOptionDomId]);

  const runAction = (action: EditorAction) => {
    if (!action.enabled(context)) {
      return;
    }
    onClose({ restoreFocus: !action.managesFocus });
    action.run(context);
  };

  return (
    <div
      className={styles.modalBackdrop}
      onMouseDown={(event) => {
        event.nativeEvent.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.target === event.currentTarget) {
          event.preventDefault();
          onClose({ restoreFocus: true });
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className={styles.paletteDialog}
        onMouseDown={(event) => {
          if (event.target !== inputRef.current && event.target !== listRef.current) {
            event.preventDefault();
          }
        }}
        onClick={() => {
          if (document.activeElement !== inputRef.current) {
            inputRef.current?.focus();
          }
        }}
      >
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listboxId}
          aria-activedescendant={activeOptionDomId}
          aria-autocomplete="list"
          aria-label="Search commands"
          placeholder="Type a command or search…"
          className={styles.paletteSearch}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveId(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              if (enabledItems.length > 0) {
                const currentIdx = enabledItems.findIndex((item) => item.id === resolvedActiveId);
                const nextIdx = (currentIdx + 1) % enabledItems.length;
                keyboardNavRef.current = true;
                setActiveId(enabledItems[nextIdx]!.id);
              }
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              if (enabledItems.length > 0) {
                const currentIdx = enabledItems.findIndex((item) => item.id === resolvedActiveId);
                const nextIdx = (currentIdx - 1 + enabledItems.length) % enabledItems.length;
                keyboardNavRef.current = true;
                setActiveId(enabledItems[nextIdx]!.id);
              }
            } else if (event.key === "Enter") {
              event.preventDefault();
              const picked = enabledItems.find((item) => item.id === resolvedActiveId);
              if (picked) {
                runAction(picked);
              }
            }
          }}
        />

        <div
          ref={listRef}
          id={listboxId}
          role="listbox"
          aria-label="Editor actions"
          className={styles.paletteList}
        >
          {grouped.length === 0 ? (
            <div className={styles.paletteEmpty}>No matching actions</div>
          ) : (
            grouped.map((section) => {
              const headingId = `${baseId}-grp-${section.group.replace(/\s+/g, "-")}`;
              return (
                <div
                  key={section.group}
                  role="group"
                  aria-labelledby={headingId}
                  className={styles.paletteGroup}
                >
                  <div id={headingId} className={styles.paletteGroupTitle}>
                    {section.group}
                  </div>
                  {section.items.map(({ action, enabled }) => {
                    const isHighlighted = enabled && action.id === resolvedActiveId;
                    const reason = !enabled ? (action.disabledReason?.(context) ?? null) : null;
                    const reasonId = reason ? `${optionDomId(action.id)}-reason` : undefined;
                    const combos = action.shortcut
                      ? formatShortcutCombos(action.shortcut, isMac)
                      : null;
                    return (
                      <div
                        key={action.id}
                        id={optionDomId(action.id)}
                        role="option"
                        aria-selected={isHighlighted}
                        aria-disabled={!enabled}
                        aria-describedby={reasonId}
                        title={reason ?? undefined}
                        className={[
                          styles.paletteOption,
                          isHighlighted ? styles.paletteOptionActive : "",
                          !enabled ? styles.paletteOptionDisabled : "",
                        ]
                          .filter(Boolean)
                          .join(" ")}
                        onMouseEnter={() => {
                          if (enabled) {
                            setActiveId(action.id);
                          }
                        }}
                        onClick={() => {
                          if (enabled) {
                            runAction(action);
                          }
                        }}
                      >
                        <span className={styles.paletteOptionTitle}>{action.title}</span>
                        {reason ? (
                          <span id={reasonId} className={styles.paletteOptionReason}>
                            {reason}
                          </span>
                        ) : combos ? (
                          <span className={styles.shortcutGroup}>
                            {combos.map((keys, comboIdx) => (
                              <span key={comboIdx} className={styles.shortcutCombo}>
                                {comboIdx > 0 ? (
                                  <span className={styles.shortcutOr}>or</span>
                                ) : null}
                                {keys.map((k, kIdx) => (
                                  <kbd key={kIdx} className={styles.kbd}>
                                    {k}
                                  </kbd>
                                ))}
                              </span>
                            ))}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

export function CommandPalette({ open, ...rest }: CommandPaletteProps) {
  if (!open) {
    return null;
  }
  return <CommandPaletteBody {...rest} />;
}
