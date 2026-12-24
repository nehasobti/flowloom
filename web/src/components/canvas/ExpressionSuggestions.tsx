"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  DATA_FIELD_DRAG_MIME,
  parseDataFieldPayload,
  type DataFieldPayload,
} from "@/lib/canvas/data-fields";
import {
  applyInputTextEdit,
  computeMinimalTextReplacement,
  insertDataField,
  type DataInsertResult,
  type DataTargetProps,
  type InsertTargetKind,
} from "@/lib/canvas/data-insert";
import {
  applySuggestion,
  buildSuggestions,
  getActiveFunctionCall,
  getSuggestionContext,
  type ActiveFunctionCall,
  type ExpressionSuggestion,
  type SuggestionSources,
} from "@/lib/canvas/expression-suggest";
import type { FieldPreviewState } from "@/lib/canvas/use-expression-preview";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";
import { ExpressionEditorDialog } from "./ExpressionEditorDialog";
import styles from "./WorkflowCanvas.module.css";

export interface ExpressionSuggestionsProps {
  id: string;
  suggestions: readonly ExpressionSuggestion[];
  activeIndex: number;
  inline?: boolean;
  onHover: (index: number) => void;
  onSelect: (suggestion: ExpressionSuggestion) => void;
}

export function ExpressionSuggestions({
  id,
  suggestions,
  activeIndex,
  inline = false,
  onHover,
  onSelect,
}: ExpressionSuggestionsProps) {
  if (suggestions.length === 0) {
    return null;
  }

  return (
    <ul
      id={id}
      role="listbox"
      aria-label="Expression suggestions"
      className={inline ? styles.suggestListInline : styles.suggestList}
    >
      {suggestions.map((item, idx) => {
        const isActive = idx === activeIndex;
        return (
          <li
            key={`${item.label}-${idx}`}
            id={`${id}-opt-${idx}`}
            role="option"
            aria-selected={isActive}
            className={
              isActive
                ? `${styles.suggestOption} ${styles.suggestOptionActive}`
                : styles.suggestOption
            }
            onMouseEnter={() => onHover(idx)}
            onMouseDown={(event) => {
              event.preventDefault();
              onSelect(item);
            }}
          >
            <span className={styles.suggestLabel}>{item.label}</span>
            <span className={styles.suggestDetail}>{item.detail}</span>
          </li>
        );
      })}
    </ul>
  );
}

function FunctionHelpLine({ id, activeCall }: { id: string; activeCall: ActiveFunctionCall }) {
  const { fn, activeParamIndex } = activeCall;
  const params = fn.params ?? [];

  return (
    <div id={id} role="status" aria-live="polite" className={styles.fnHelpLine}>
      <code className={styles.fnHelpSignature}>
        {params.length > 0 ? (
          <>
            {fn.name}(
            {params.map((p, idx) => {
              const prefix = p.variadic ? "..." : "";
              const suffix = p.optional && !p.variadic ? "?" : "";
              const label = `${prefix}${p.name}${suffix}: ${p.type}`;
              const isCurrent = idx === activeParamIndex;
              return (
                <span key={p.name}>
                  {idx > 0 ? ", " : null}
                  {isCurrent ? (
                    <strong className={styles.fnHelpActiveParam}>{label}</strong>
                  ) : (
                    label
                  )}
                </span>
              );
            })}
            )
          </>
        ) : (
          fn.signature
        )}
      </code>
      <span className={styles.fnHelpDescription}> — {fn.description}</span>
    </div>
  );
}

export interface ExpandDialogConfig {
  title: string;
  error?: string | null;
  exprError?: ExpressionSyntaxError | null;
  previewState?: FieldPreviewState;
  previewFieldPath?: string;
}

export interface ExpressionInputProps extends DataTargetProps {
  id?: string;
  className?: string;
  value: string;
  onChange: (value: string, options?: { fromDataInsert?: boolean }) => void;
  disabled?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  spellCheck?: boolean;
  preventNewlines?: boolean;
  jsonStringMode?: boolean;
  inlineSuggestions?: boolean;
  escapeHandlerRef?: React.MutableRefObject<(() => boolean) | null>;
  initialCursor?: number | null;
  onCursorChange?: (cursor: number) => void;
  expandDialog?: ExpandDialogConfig;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  sources: SuggestionSources;
  dataInsertKind?: InsertTargetKind;
}

export function ExpressionInput({
  id,
  className,
  value,
  onChange,
  disabled = false,
  readOnly = false,
  placeholder,
  multiline = false,
  rows,
  spellCheck,
  preventNewlines = false,
  jsonStringMode = false,
  inlineSuggestions = false,
  escapeHandlerRef,
  initialCursor = null,
  onCursorChange,
  expandDialog,
  "aria-label": ariaLabel,
  "aria-invalid": ariaInvalid,
  "aria-describedby": ariaDescribedBy,
  sources,
  dataInsertKind,
  dataTargetId,
  onFocusDataTarget,
  onRegisterDataTarget,
  onDataInsertNotice,
}: ExpressionInputProps) {
  const listboxId = useId();
  const helpLineId = useId();
  const fieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const pendingDataInsertRef = useRef(false);
  const execChangeFiredRef = useRef(false);
  const suppressSyncChangeRef = useRef(false);
  const initialFocusAppliedRef = useRef(false);
  const selectionRef = useRef<{ start: number; end: number; hasFocused: boolean }>({
    start: initialCursor ?? value.length,
    end: initialCursor ?? value.length,
    hasFocused: initialCursor !== null,
  });

  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState<number>(initialCursor ?? value.length);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [dismissedHelpCallKey, setDismissedHelpCallKey] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [dialogOpenValue, setDialogOpenValue] = useState<string | null>(null);
  const [dialogInitialCursor, setDialogInitialCursor] = useState(0);

  const isNonEditable = disabled || readOnly;

  const latestRef = useRef({ value, onChange, disabled: isNonEditable, dataInsertKind });
  useEffect(() => {
    latestRef.current = { value, onChange, disabled: isNonEditable, dataInsertKind };
  }, [dataInsertKind, isNonEditable, onChange, value]);

  // Apply initial cursor & focus once when mounted inside ExpressionEditorDialog
  useEffect(() => {
    if (initialCursor === null || initialFocusAppliedRef.current) {
      return;
    }
    initialFocusAppliedRef.current = true;
    const el = fieldRef.current;
    if (el) {
      const clamped = Math.max(0, Math.min(initialCursor, el.value.length));
      el.focus();
      el.setSelectionRange(clamped, clamped);
      selectionRef.current = { start: clamped, end: clamped, hasFocused: true };
      onCursorChange?.(clamped);
    }
  }, [initialCursor, onCursorChange]);

  useLayoutEffect(() => {
    const nextCursor = pendingCursorRef.current;
    if (nextCursor === null) {
      return;
    }
    pendingCursorRef.current = null;
    const el = fieldRef.current;
    if (el) {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    }
  }, [focusTick, value]);

  const applyDataPayload = useCallback(
    (payload: DataFieldPayload): DataInsertResult => {
      const {
        value: curVal,
        onChange: curOnChange,
        disabled: curDisabled,
        dataInsertKind: curKind,
      } = latestRef.current;
      if (curDisabled || !curKind) {
        return { ok: false, reason: "This setting cannot accept fields." };
      }
      const sel = selectionRef.current;
      const start = sel.hasFocused ? sel.start : curVal.length;
      const end = sel.hasFocused ? sel.end : curVal.length;
      const res = insertDataField(curVal, curKind, payload, start, end);
      if (!res.ok) {
        return res;
      }
      pendingCursorRef.current = res.cursor;
      selectionRef.current = { start: res.cursor, end: res.cursor, hasFocused: true };
      setCursor(res.cursor);
      onCursorChange?.(res.cursor);
      setActiveIndex(0);
      setDismissedKey(null);
      setFocusTick((prev) => prev + 1);
      applyInputTextEdit({
        element: fieldRef.current,
        currentText: curVal,
        replaceStart: res.replaceStart,
        replaceEnd: res.replaceEnd,
        insertedText: res.insertedText,
        nextFullText: res.text,
        nextCursor: res.cursor,
        onBeforeExecCommand: () => {
          pendingDataInsertRef.current = true;
          execChangeFiredRef.current = false;
        },
        didChangeFire: () => execChangeFiredRef.current,
        onFallbackChange: (nextText) => {
          pendingDataInsertRef.current = false;
          curOnChange(nextText, { fromDataInsert: true });
        },
      });
      return res;
    },
    [onCursorChange],
  );

  useEffect(() => {
    if (!dataTargetId || !onRegisterDataTarget || !dataInsertKind || isNonEditable) {
      return;
    }
    onRegisterDataTarget(dataTargetId, { insert: applyDataPayload });
    return () => {
      onRegisterDataTarget(dataTargetId, null);
    };
  }, [applyDataPayload, dataInsertKind, dataTargetId, isNonEditable, onRegisterDataTarget]);

  const context = useMemo(
    () =>
      focused && !isNonEditable ? getSuggestionContext(value, cursor, { jsonStringMode }) : null,
    [cursor, focused, isNonEditable, jsonStringMode, value],
  );

  const suggestions = useMemo(
    () => (context ? buildSuggestions(context, sources) : []),
    [context, sources],
  );

  const activeCall = useMemo(
    () =>
      focused && !isNonEditable
        ? getActiveFunctionCall(value, cursor, sources.functions, { jsonStringMode })
        : null,
    [cursor, focused, isNonEditable, jsonStringMode, sources.functions, value],
  );

  const currentKey = `${value}\u0000${cursor}`;
  const isOpen =
    focused &&
    !isNonEditable &&
    context !== null &&
    suggestions.length > 0 &&
    dismissedKey !== currentKey;
  const clampedActiveIndex =
    suggestions.length > 0 ? Math.min(activeIndex, suggestions.length - 1) : 0;

  const showHelpLine = Boolean(activeCall && dismissedHelpCallKey !== activeCall.callKey);

  useEffect(() => {
    if (!escapeHandlerRef) {
      return;
    }
    escapeHandlerRef.current = () => {
      if (isOpen) {
        setDismissedKey(currentKey);
        return true;
      }
      if (showHelpLine && activeCall) {
        setDismissedHelpCallKey(activeCall.callKey);
        return true;
      }
      return false;
    };
    return () => {
      escapeHandlerRef.current = null;
    };
  }, [activeCall, currentKey, escapeHandlerRef, isOpen, showHelpLine]);

  const selectSuggestion = (suggestion: ExpressionSuggestion) => {
    if (!context) {
      return;
    }
    const applied = applySuggestion(value, context, suggestion);
    pendingCursorRef.current = applied.cursor;
    selectionRef.current = { start: applied.cursor, end: applied.cursor, hasFocused: true };
    setCursor(applied.cursor);
    onCursorChange?.(applied.cursor);
    setActiveIndex(0);
    setDismissedKey(null);
    setFocusTick((prev) => prev + 1);
    applyInputTextEdit({
      element: fieldRef.current,
      currentText: value,
      replaceStart: applied.replaceStart,
      replaceEnd: applied.replaceEnd,
      insertedText: applied.insertedText,
      nextFullText: applied.text,
      nextCursor: applied.cursor,
      onBeforeExecCommand: () => {
        pendingDataInsertRef.current = false;
        execChangeFiredRef.current = false;
      },
      didChangeFire: () => execChangeFiredRef.current,
      onFallbackChange: (nextText) => {
        onChange(nextText);
      },
    });
  };

  const syncCursor = (target: HTMLInputElement | HTMLTextAreaElement) => {
    const nextStart = target.selectionStart ?? target.value.length;
    const nextEnd = target.selectionEnd ?? nextStart;
    selectionRef.current = { start: nextStart, end: nextEnd, hasFocused: true };
    setCursor(nextStart);
    onCursorChange?.(nextStart);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (isOpen) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % suggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        const chosen = suggestions[clampedActiveIndex];
        if (chosen) {
          selectSuggestion(chosen);
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setDismissedKey(currentKey);
        return;
      }
    }

    if (event.key === "Escape" && showHelpLine && activeCall) {
      event.preventDefault();
      event.stopPropagation();
      setDismissedHelpCallKey(activeCall.callKey);
      return;
    }

    if (preventNewlines && event.key === "Enter") {
      event.preventDefault();
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!preventNewlines || isNonEditable) {
      return;
    }
    const pasted = event.clipboardData.getData("text/plain");
    if (!/[\r\n]/.test(pasted)) {
      return;
    }
    event.preventDefault();
    const cleaned = pasted.replace(/\r?\n/g, " ");
    const el = event.currentTarget;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? start;
    const nextFullText = `${value.slice(0, start)}${cleaned}${value.slice(end)}`;
    const nextCursor = start + cleaned.length;
    pendingCursorRef.current = nextCursor;
    selectionRef.current = { start: nextCursor, end: nextCursor, hasFocused: true };
    setCursor(nextCursor);
    onCursorChange?.(nextCursor);
    setFocusTick((prev) => prev + 1);
    applyInputTextEdit({
      element: el,
      currentText: value,
      replaceStart: start,
      replaceEnd: end,
      insertedText: cleaned,
      nextFullText,
      nextCursor,
      onBeforeExecCommand: () => {
        pendingDataInsertRef.current = false;
        execChangeFiredRef.current = false;
      },
      didChangeFire: () => execChangeFiredRef.current,
      onFallbackChange: (nextText) => {
        onChange(nextText);
      },
    });
  };

  const inputClassName = dragOver
    ? `${className ?? ""} ${styles.dropTargetActive}`.trim()
    : className;

  const describedByIds = [ariaDescribedBy, showHelpLine ? helpLineId : undefined]
    .filter(Boolean)
    .join(" ");

  const displayedValue = dialogOpen && dialogOpenValue !== null ? dialogOpenValue : value;

  const sharedProps = {
    id,
    className: inputClassName,
    value: displayedValue,
    disabled,
    readOnly,
    placeholder,
    spellCheck,
    role: "combobox" as const,
    autoComplete: "off",
    "aria-autocomplete": "list" as const,
    "aria-expanded": isOpen,
    "aria-controls": isOpen ? listboxId : undefined,
    "aria-activedescendant": isOpen ? `${listboxId}-opt-${clampedActiveIndex}` : undefined,
    "aria-label": ariaLabel,
    "aria-invalid": ariaInvalid,
    "aria-describedby": describedByIds || undefined,
    onFocus: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFocused(true);
      syncCursor(event.currentTarget);
      if (dataTargetId && dataInsertKind && !isNonEditable) {
        onFocusDataTarget?.(dataTargetId);
      }
    },
    onBlur: () => {
      setFocused(false);
    },
    onClick: (event: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      syncCursor(event.currentTarget);
    },
    onSelect: (event: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      syncCursor(event.currentTarget);
    },
    onKeyUp: (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (
        event.key !== "ArrowDown" &&
        event.key !== "ArrowUp" &&
        event.key !== "Enter" &&
        event.key !== "Tab" &&
        event.key !== "Escape"
      ) {
        syncCursor(event.currentTarget);
      }
    },
    onKeyDown: handleKeyDown,
    onPaste: handlePaste,
    onDragOver: (event: React.DragEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (isNonEditable || !dataInsertKind) {
        return;
      }
      if (event.dataTransfer.types.includes(DATA_FIELD_DRAG_MIME)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
        setDragOver(true);
      }
    },
    onDragLeave: () => {
      setDragOver(false);
    },
    onDrop: (event: React.DragEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDragOver(false);
      if (isNonEditable || !dataInsertKind) {
        return;
      }
      const payload = parseDataFieldPayload(event.dataTransfer.getData(DATA_FIELD_DRAG_MIME));
      if (!payload) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const res = applyDataPayload(payload);
      if (res.ok) {
        onDataInsertNotice?.(null);
        if (dataTargetId) {
          onFocusDataTarget?.(dataTargetId);
        }
      } else {
        onDataInsertNotice?.(res.reason);
      }
    },
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (readOnly) {
        return;
      }
      execChangeFiredRef.current = true;
      if (suppressSyncChangeRef.current) {
        setDialogOpenValue(event.target.value);
        return;
      }
      const fromDataInsert = pendingDataInsertRef.current;
      pendingDataInsertRef.current = false;
      let nextValue = event.target.value;
      if (preventNewlines && /[\r\n]/.test(nextValue)) {
        nextValue = nextValue.replace(/\r?\n/g, " ");
      }
      const nextStart = event.target.selectionStart ?? nextValue.length;
      const nextEnd = event.target.selectionEnd ?? nextStart;
      selectionRef.current = { start: nextStart, end: nextEnd, hasFocused: true };
      setCursor(nextStart);
      onCursorChange?.(nextStart);
      setActiveIndex(0);
      setDismissedKey(null);
      if (fromDataInsert) {
        onChange(nextValue, { fromDataInsert: true });
      } else {
        onChange(nextValue);
      }
    },
  };

  const handleOpenDialog = () => {
    const start = selectionRef.current.hasFocused ? selectionRef.current.start : value.length;
    setFocused(false);
    setDialogOpenValue(value);
    setDialogInitialCursor(Math.max(0, Math.min(start, value.length)));
    setDialogOpen(true);
  };

  const handleCloseDialog = (finalCursor: number) => {
    const startVal = dialogOpenValue ?? value;
    const endVal = value;
    const clamped = Math.max(0, Math.min(finalCursor, endVal.length));

    if (endVal !== startVal && fieldRef.current && !isNonEditable) {
      const { replaceStart, replaceEnd, insertedText } = computeMinimalTextReplacement(
        startVal,
        endVal,
      );
      suppressSyncChangeRef.current = true;
      try {
        applyInputTextEdit({
          element: fieldRef.current,
          currentText: startVal,
          replaceStart,
          replaceEnd,
          insertedText,
          nextFullText: endVal,
          nextCursor: clamped,
          onBeforeExecCommand: () => {
            execChangeFiredRef.current = false;
          },
          didChangeFire: () => execChangeFiredRef.current,
          onFallbackChange: () => {
            // Setting already holds endVal; React will sync the input value on re-render.
          },
        });
      } finally {
        suppressSyncChangeRef.current = false;
      }
    }

    setDialogOpen(false);
    setDialogOpenValue(null);
    selectionRef.current = { start: clamped, end: clamped, hasFocused: true };
    setCursor(clamped);
    pendingCursorRef.current = clamped;
    setFocusTick((prev) => prev + 1);
  };

  return (
    <div className={styles.suggestAnchor}>
      <div className={expandDialog ? styles.exprInputWithExpand : undefined}>
        {multiline ? (
          <textarea
            ref={(el) => {
              fieldRef.current = el;
            }}
            rows={rows}
            {...sharedProps}
          />
        ) : (
          <input
            ref={(el) => {
              fieldRef.current = el;
            }}
            type="text"
            {...sharedProps}
          />
        )}
        {expandDialog ? (
          <button
            type="button"
            className={styles.exprExpandButton}
            aria-label="Open larger editor"
            title="Open larger editor"
            onClick={handleOpenDialog}
          >
            ⤢
          </button>
        ) : null}
      </div>

      {showHelpLine && activeCall ? (
        <FunctionHelpLine id={helpLineId} activeCall={activeCall} />
      ) : null}

      {isOpen ? (
        inlineSuggestions ? (
          <ExpressionSuggestions
            id={listboxId}
            suggestions={suggestions}
            activeIndex={clampedActiveIndex}
            inline={true}
            onHover={setActiveIndex}
            onSelect={selectSuggestion}
          />
        ) : (
          <div className={styles.suggestListWrap}>
            <ExpressionSuggestions
              id={listboxId}
              suggestions={suggestions}
              activeIndex={clampedActiveIndex}
              onHover={setActiveIndex}
              onSelect={selectSuggestion}
            />
          </div>
        )
      ) : null}

      {expandDialog && dialogOpen ? (
        <ExpressionEditorDialog
          open={dialogOpen}
          title={expandDialog.title}
          value={value}
          editable={!isNonEditable}
          allowNewlines={multiline}
          jsonStringMode={jsonStringMode}
          initialCursor={dialogInitialCursor}
          sources={sources}
          error={expandDialog.error}
          exprError={expandDialog.exprError}
          previewState={expandDialog.previewState}
          previewFieldPath={expandDialog.previewFieldPath}
          onChange={onChange}
          onClose={handleCloseDialog}
        />
      ) : null}
    </div>
  );
}
