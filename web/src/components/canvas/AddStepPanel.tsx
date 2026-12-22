"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { NODE_TYPE_META } from "@/lib/canvas/graph-to-flow";
import {
  filterKnownStepTypes,
  toggleFavouriteStep,
  useStepPreferences,
} from "@/lib/canvas/step-preferences";
import type { NodeTypeDescriptor } from "@/lib/node-types";
import type { WorkflowNodeType } from "@/lib/workflow-types";
import styles from "./WorkflowCanvas.module.css";

export const NODE_DRAG_MIME = "application/x-flowloom-node-type";

export interface AddStepPanelProps {
  open: boolean;
  hasTrigger: boolean;
  nodeTypes: readonly NodeTypeDescriptor[] | null;
  loadingNodeTypes?: boolean;
  onRetryLoad?: () => void;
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

interface PanelSection {
  id: string;
  title: string;
  items: NodeTypeDescriptor[];
}

export function AddStepPanel({
  open,
  hasTrigger,
  nodeTypes,
  loadingNodeTypes = false,
  onRetryLoad,
  onToggle,
  onClose,
  onAddStep,
}: AddStepPanelProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const retryButtonRef = useRef<HTMLButtonElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const keyboardNavRef = useRef(false);
  const panelId = useId();
  const { favourites, recent } = useStepPreferences();

  const knownTypes = useMemo(
    () => new Set((nodeTypes ?? []).map((item) => item.type)),
    [nodeTypes],
  );
  const descriptorByType = useMemo(
    () => new Map((nodeTypes ?? []).map((item) => [item.type, item])),
    [nodeTypes],
  );

  const validFavourites = useMemo(
    () => filterKnownStepTypes(favourites, knownTypes),
    [favourites, knownTypes],
  );
  const favouriteSet = useMemo(() => new Set(validFavourites), [validFavourites]);
  const validRecent = useMemo(() => filterKnownStepTypes(recent, knownTypes), [knownTypes, recent]);

  const matchesQuery = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (item: NodeTypeDescriptor) => {
      if (!q) {
        return true;
      }
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
      );
    };
  }, [query]);

  const sections = useMemo<PanelSection[]>(() => {
    if (!nodeTypes) {
      return [];
    }
    const list: PanelSection[] = [];

    const favItems = validFavourites
      .map((type) => descriptorByType.get(type as WorkflowNodeType))
      .filter((item): item is NodeTypeDescriptor => Boolean(item) && matchesQuery(item!));
    if (favItems.length > 0) {
      list.push({ id: "favourites", title: "Favourites", items: favItems });
    }

    const recentItems = validRecent
      .map((type) => descriptorByType.get(type as WorkflowNodeType))
      .filter((item): item is NodeTypeDescriptor => Boolean(item) && matchesQuery(item!));
    if (recentItems.length > 0) {
      list.push({ id: "recent", title: "Recently used", items: recentItems });
    }

    const triggerItems = nodeTypes.filter(
      (item) => item.group === "triggers" && matchesQuery(item),
    );
    if (triggerItems.length > 0) {
      list.push({ id: "triggers", title: "Triggers", items: triggerItems });
    }

    const actionItems = nodeTypes.filter((item) => item.group === "actions" && matchesQuery(item));
    if (actionItems.length > 0) {
      list.push({ id: "actions", title: "Actions", items: actionItems });
    }

    return list;
  }, [descriptorByType, matchesQuery, nodeTypes, validFavourites, validRecent]);

  const selectableRows = useMemo(() => {
    const rows: Array<{ rowKey: string; item: NodeTypeDescriptor }> = [];
    for (const section of sections) {
      for (const item of section.items) {
        if (!(item.trigger && hasTrigger)) {
          rows.push({ rowKey: `${section.id}:${item.type}`, item });
        }
      }
    }
    return rows;
  }, [hasTrigger, sections]);

  const clampedIndex =
    selectableRows.length === 0 ? -1 : Math.min(activeIndex, selectableRows.length - 1);
  const activeRowKey = clampedIndex >= 0 ? (selectableRows[clampedIndex]?.rowKey ?? null) : null;

  useEffect(() => {
    if (!open) {
      return;
    }
    if (nodeTypes === null) {
      if (!loadingNodeTypes) {
        retryButtonRef.current?.focus();
      }
    } else {
      searchRef.current?.focus();
    }
  }, [loadingNodeTypes, nodeTypes, open]);

  useEffect(() => {
    if (!open || !activeRowKey || !keyboardNavRef.current) {
      return;
    }
    keyboardNavRef.current = false;
    const rowEl = rowRefs.current.get(activeRowKey);
    if (rowEl && typeof rowEl.scrollIntoView === "function") {
      rowEl.scrollIntoView({ block: "nearest" });
    }
  }, [activeRowKey, open]);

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

  const handlePick = (item: NodeTypeDescriptor) => {
    if (item.trigger && hasTrigger) {
      return;
    }
    setQuery("");
    setActiveIndex(0);
    onAddStep(item.type);
    onClose();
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
          {nodeTypes === null ? (
            <div className={styles.addStepError} role="alert">
              <p className={styles.addStepErrorText}>Could not load steps</p>
              {onRetryLoad ? (
                <button
                  ref={retryButtonRef}
                  type="button"
                  className={styles.addStepRetryButton}
                  disabled={loadingNodeTypes}
                  onClick={onRetryLoad}
                >
                  {loadingNodeTypes ? "Loading…" : "Retry"}
                </button>
              ) : null}
            </div>
          ) : (
            <>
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
                    if (selectableRows.length > 0) {
                      keyboardNavRef.current = true;
                      setActiveIndex((prev) => (prev + 1) % selectableRows.length);
                    }
                  } else if (event.key === "ArrowUp") {
                    event.preventDefault();
                    if (selectableRows.length > 0) {
                      keyboardNavRef.current = true;
                      setActiveIndex(
                        (prev) => (prev - 1 + selectableRows.length) % selectableRows.length,
                      );
                    }
                  } else if (event.key === "Enter") {
                    event.preventDefault();
                    const picked =
                      clampedIndex >= 0 ? selectableRows[clampedIndex]?.item : undefined;
                    if (picked) {
                      handlePick(picked);
                    }
                  }
                }}
              />

              <div role="listbox" aria-label="Step types" className={styles.addStepList}>
                {sections.length === 0 ? (
                  <div className={styles.addStepEmpty}>No matching steps</div>
                ) : (
                  sections.map((section) => (
                    <div
                      key={section.id}
                      className={styles.addStepGroup}
                      role="group"
                      aria-label={section.title}
                    >
                      <div className={styles.addStepGroupTitle}>{section.title}</div>
                      {section.items.map((item) => {
                        const rowKey = `${section.id}:${item.type}`;
                        const disabled = item.trigger && hasTrigger;
                        const isHighlighted = !disabled && rowKey === activeRowKey;
                        const isFav = favouriteSet.has(item.type);
                        const shortIcon = NODE_TYPE_META[item.type].shortIcon;
                        return (
                          <div
                            key={rowKey}
                            ref={(el) => {
                              if (el) {
                                rowRefs.current.set(rowKey, el);
                              } else {
                                rowRefs.current.delete(rowKey);
                              }
                            }}
                            className={styles.addStepRow}
                          >
                            <button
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
                                {shortIcon}
                              </span>
                              <span className={styles.addStepMeta}>
                                <span className={styles.addStepLabel}>{item.label}</span>
                                <span className={styles.addStepDesc}>
                                  {disabled ? "A workflow has one trigger" : item.description}
                                </span>
                              </span>
                            </button>
                            <button
                              type="button"
                              className={
                                isFav
                                  ? `${styles.addStepStarButton} ${styles.addStepStarButtonActive}`
                                  : styles.addStepStarButton
                              }
                              aria-label={
                                isFav
                                  ? `Remove ${item.label} from favourites`
                                  : `Add ${item.label} to favourites`
                              }
                              aria-pressed={isFav}
                              title={isFav ? "Remove from favourites" : "Add to favourites"}
                              onClick={() => {
                                toggleFavouriteStep(item.type);
                                if (isFav && section.id === "favourites") {
                                  searchRef.current?.focus();
                                }
                              }}
                            >
                              <svg
                                width="14"
                                height="14"
                                viewBox="0 0 16 16"
                                fill={isFav ? "currentColor" : "none"}
                                stroke="currentColor"
                                strokeWidth="1.5"
                                strokeLinejoin="round"
                                aria-hidden="true"
                              >
                                <path d="M8 1.5l2 4.1 4.5.65-3.25 3.17.77 4.48L8 11.78 3.98 13.9l.77-4.48L1.5 6.25l4.5-.65L8 1.5z" />
                              </svg>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
