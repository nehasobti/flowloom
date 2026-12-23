"use client";

import { useEffect, useId, useMemo, useRef } from "react";
import {
  EDITOR_ACTION_GROUPS,
  formatShortcutCombos,
  type EditorAction,
  type EditorActionGroup,
} from "@/lib/canvas/command-registry";
import styles from "./WorkflowCanvas.module.css";

export interface ShortcutsDialogProps {
  open: boolean;
  actions: readonly EditorAction[];
  isMac: boolean;
  onClose: () => void;
}

export function ShortcutsDialog({ open, actions, isMac, onClose }: ShortcutsDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    closeButtonRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleDocumentKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        onClose();
        return;
      }
      if (event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        closeButtonRef.current?.focus();
      }
    };
    document.addEventListener("keydown", handleDocumentKeyDown, true);
    return () => document.removeEventListener("keydown", handleDocumentKeyDown, true);
  }, [onClose, open]);

  const grouped = useMemo(() => {
    const byGroup = new Map<EditorActionGroup, EditorAction[]>();
    for (const action of actions) {
      if (!action.shortcut) {
        continue;
      }
      const list = byGroup.get(action.group) ?? [];
      list.push(action);
      byGroup.set(action.group, list);
    }
    return EDITOR_ACTION_GROUPS.map((group) => ({
      group,
      items: byGroup.get(group) ?? [],
    })).filter((section) => section.items.length > 0);
  }, [actions]);

  if (!open) {
    return null;
  }

  return (
    <div
      className={styles.modalBackdrop}
      onMouseDown={(event) => {
        event.nativeEvent.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.target === event.currentTarget) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.shortcutsDialog}
        onMouseDown={(event) => {
          if (event.target !== closeButtonRef.current && event.target !== listRef.current) {
            event.preventDefault();
          }
        }}
        onClick={() => {
          if (!dialogRef.current?.contains(document.activeElement)) {
            closeButtonRef.current?.focus();
          }
        }}
      >
        <div className={styles.shortcutsHeader}>
          <h2 id={titleId} className={styles.shortcutsTitle}>
            Keyboard shortcuts
          </h2>
          <button
            ref={closeButtonRef}
            type="button"
            className={styles.closeRunButton}
            aria-label="Close keyboard shortcuts"
            title="Close"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <div ref={listRef} className={styles.shortcutsList}>
          {grouped.map((section) => (
            <div key={section.group} className={styles.shortcutsGroup}>
              <h3 className={styles.shortcutsGroupTitle}>{section.group}</h3>
              <ul className={styles.shortcutsItems}>
                {section.items.map((action) => {
                  const combos = formatShortcutCombos(action.shortcut!, isMac);
                  return (
                    <li key={action.id} className={styles.shortcutsRow}>
                      <span className={styles.shortcutsActionTitle}>{action.title}</span>
                      <span className={styles.shortcutGroup}>
                        {combos.map((keys, comboIdx) => (
                          <span key={comboIdx} className={styles.shortcutCombo}>
                            {comboIdx > 0 ? <span className={styles.shortcutOr}>or</span> : null}
                            {keys.map((k, kIdx) => (
                              <kbd key={kIdx} className={styles.kbd}>
                                {k}
                              </kbd>
                            ))}
                          </span>
                        ))}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
