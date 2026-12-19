"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { STEP_CATALOG, type StepCatalogItem } from "@/lib/canvas/editor-commands";
import type { WorkflowNodeType } from "@/lib/workflow-types";
import styles from "./WorkflowCanvas.module.css";

export const NODE_DRAG_MIME = "application/x-flowloom-node-type";

export interface AddStepPanelProps {
  open: boolean;
  hasTrigger: boolean;
  onToggle: () => void;
  onClose: () => void;
  onAddStep: (type: WorkflowNodeType) => void;
}

const ACCENT_CLASS: Record<WorkflowNodeType, string> = {
  manualTrigger: styles.iconTrigger ?? "",
  webhookTrigger: styles.iconWebhook ?? "",
  set: styles.iconSet ?? "",
  if: styles.iconIf ?? "",
  httpRequest: styles.iconHttp ?? "",
};

export function AddStepPanel({
  open,
  hasTrigger,
  onToggle,
  onClose,
  onAddStep,
}: AddStepPanelProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const panelId = useId();

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return [...STEP_CATALOG];
    }
    return STEP_CATALOG.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q),
    );
  }, [query]);

  const selectableItems = useMemo(
    () => filteredItems.filter((item) => !(item.group === "triggers" && hasTrigger)),
    [filteredItems, hasTrigger],
  );

  const clampedIndex =
    selectableItems.length === 0 ? -1 : Math.min(activeIndex, selectableItems.length - 1);
  const activeType = clampedIndex >= 0 ? selectableItems[clampedIndex]?.type : null;

  useEffect(() => {
    if (!open) {
      return;
    }
    searchRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && !rootRef.current?.contains(target)) {
        onClose();
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [onClose, open]);

  const handlePick = (item: StepCatalogItem) => {
    if (item.group === "triggers" && hasTrigger) {
      return;
    }
    setQuery("");
    setActiveIndex(0);
    onAddStep(item.type);
    onClose();
  };

  const triggerItems = filteredItems.filter((i) => i.group === "triggers");
  const actionItems = filteredItems.filter((i) => i.group === "actions");

  const renderGroup = (title: string, items: StepCatalogItem[]) => {
    if (items.length === 0) {
      return null;
    }
    return (
      <div className={styles.addStepGroup}>
        <div className={styles.addStepGroupTitle}>{title}</div>
        {items.map((item) => {
          const disabled = item.group === "triggers" && hasTrigger;
          const isHighlighted = !disabled && item.type === activeType;
          return (
            <button
              key={item.type}
              type="button"
              role="option"
              aria-selected={isHighlighted}
              aria-disabled={disabled}
              disabled={disabled}
              draggable={!disabled}
              title={disabled ? "A workflow has one trigger" : undefined}
              className={
                isHighlighted
                  ? `${styles.addStepItem} ${styles.addStepItemActive}`
                  : styles.addStepItem
              }
              onClick={() => handlePick(item)}
              onDragStart={(event) => {
                if (disabled) {
                  event.preventDefault();
                  return;
                }
                event.dataTransfer.setData(NODE_DRAG_MIME, item.type);
                event.dataTransfer.effectAllowed = "copy";
              }}
            >
              <span
                className={`${styles.addStepIcon} ${ACCENT_CLASS[item.type]}`}
                aria-hidden="true"
              >
                {item.shortIcon}
              </span>
              <span className={styles.addStepMeta}>
                <span className={styles.addStepLabel}>{item.label}</span>
                <span className={styles.addStepDesc}>
                  {disabled ? "A workflow has one trigger" : item.description}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    );
  };

  return (
    <div ref={rootRef} className={styles.addStepAnchor}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.addStepButton}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          if (!open) {
            setQuery("");
            setActiveIndex(0);
          }
          onToggle();
        }}
      >
        <span aria-hidden="true" className={styles.addStepPlus}>
          +
        </span>
        <span>Add step</span>
      </button>

      {open ? (
        <div id={panelId} role="dialog" aria-label="Add step" className={styles.addStepPopover}>
          <input
            ref={searchRef}
            type="text"
            className={styles.addStepSearch}
            placeholder="Search steps…"
            aria-label="Search steps"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                if (selectableItems.length > 0) {
                  setActiveIndex((prev) => (prev + 1) % selectableItems.length);
                }
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                if (selectableItems.length > 0) {
                  setActiveIndex(
                    (prev) => (prev - 1 + selectableItems.length) % selectableItems.length,
                  );
                }
              } else if (event.key === "Enter") {
                event.preventDefault();
                const picked = clampedIndex >= 0 ? selectableItems[clampedIndex] : undefined;
                if (picked) {
                  handlePick(picked);
                }
              }
            }}
          />

          <div role="listbox" aria-label="Step types" className={styles.addStepList}>
            {filteredItems.length === 0 ? (
              <div className={styles.addStepEmpty}>No matching steps</div>
            ) : (
              <>
                {renderGroup("Triggers", triggerItems)}
                {renderGroup("Actions", actionItems)}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
