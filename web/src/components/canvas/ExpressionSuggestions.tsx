"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  DATA_FIELD_DRAG_MIME,
  parseDataFieldPayload,
  type DataFieldPayload,
} from "@/lib/canvas/data-fields";
import {
  applyInputTextEdit,
  insertDataField,
  type DataInsertResult,
  type DataTargetProps,
  type InsertTargetKind,
} from "@/lib/canvas/data-insert";
import {
  applySuggestion,
  buildSuggestions,
  getSuggestionContext,
  type ExpressionSuggestion,
  type SuggestionSources,
} from "@/lib/canvas/expression-suggest";
import styles from "./WorkflowCanvas.module.css";

export interface ExpressionSuggestionsProps {
  id: string;
  suggestions: readonly ExpressionSuggestion[];
  activeIndex: number;
  onHover: (index: number) => void;
  onSelect: (suggestion: ExpressionSuggestion) => void;
}

export function ExpressionSuggestions({
  id,
  suggestions,
  activeIndex,
  onHover,
  onSelect,
}: ExpressionSuggestionsProps) {
  if (suggestions.length === 0) {
    return null;
  }

  return (
    <ul id={id} role="listbox" aria-label="Expression suggestions" className={styles.suggestList}>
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

export interface ExpressionInputProps extends DataTargetProps {
  id?: string;
  className?: string;
  value: string;
  onChange: (value: string, options?: { fromDataInsert?: boolean }) => void;
  disabled?: boolean;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  spellCheck?: boolean;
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
  placeholder,
  multiline = false,
  rows,
  spellCheck,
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
  const fieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const pendingDataInsertRef = useRef(false);
  const execChangeFiredRef = useRef(false);
  const selectionRef = useRef<{ start: number; end: number; hasFocused: boolean }>({
    start: value.length,
    end: value.length,
    hasFocused: false,
  });

  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState<number>(value.length);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [focusTick, setFocusTick] = useState(0);

  const latestRef = useRef({ value, onChange, disabled, dataInsertKind });
  useEffect(() => {
    latestRef.current = { value, onChange, disabled, dataInsertKind };
  }, [dataInsertKind, disabled, onChange, value]);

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

  const applyDataPayload = useCallback((payload: DataFieldPayload): DataInsertResult => {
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
  }, []);

  useEffect(() => {
    if (!dataTargetId || !onRegisterDataTarget || !dataInsertKind || disabled) {
      return;
    }
    onRegisterDataTarget(dataTargetId, { insert: applyDataPayload });
    return () => {
      onRegisterDataTarget(dataTargetId, null);
    };
  }, [applyDataPayload, dataInsertKind, dataTargetId, disabled, onRegisterDataTarget]);

  const context = useMemo(
    () => (focused && !disabled ? getSuggestionContext(value, cursor) : null),
    [cursor, disabled, focused, value],
  );

  const suggestions = useMemo(
    () => (context ? buildSuggestions(context, sources) : []),
    [context, sources],
  );

  const currentKey = `${value}\u0000${cursor}`;
  const isOpen =
    focused &&
    !disabled &&
    context !== null &&
    suggestions.length > 0 &&
    dismissedKey !== currentKey;
  const clampedActiveIndex =
    suggestions.length > 0 ? Math.min(activeIndex, suggestions.length - 1) : 0;

  const selectSuggestion = (suggestion: ExpressionSuggestion) => {
    if (!context) {
      return;
    }
    const applied = applySuggestion(value, context, suggestion);
    const shouldAutoClose = !context.isClosed && value.slice(context.replaceTo).trim().length === 0;
    const replaceStart = context.replaceFrom;
    const replaceEnd = shouldAutoClose ? value.length : context.replaceTo;
    const insertedText = shouldAutoClose ? `${suggestion.insertText} }}` : suggestion.insertText;
    pendingCursorRef.current = applied.cursor;
    selectionRef.current = { start: applied.cursor, end: applied.cursor, hasFocused: true };
    setCursor(applied.cursor);
    setActiveIndex(0);
    setDismissedKey(null);
    setFocusTick((prev) => prev + 1);
    applyInputTextEdit({
      element: fieldRef.current,
      currentText: value,
      replaceStart,
      replaceEnd,
      insertedText,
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
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (!isOpen) {
      return;
    }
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
    }
  };

  const inputClassName = dragOver
    ? `${className ?? ""} ${styles.dropTargetActive}`.trim()
    : className;

  const sharedProps = {
    id,
    className: inputClassName,
    value,
    disabled,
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
    "aria-describedby": ariaDescribedBy,
    onFocus: (event: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFocused(true);
      syncCursor(event.currentTarget);
      if (dataTargetId && dataInsertKind && !disabled) {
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
    onDragOver: (event: React.DragEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (disabled || !dataInsertKind) {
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
      if (disabled || !dataInsertKind) {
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
      execChangeFiredRef.current = true;
      const fromDataInsert = pendingDataInsertRef.current;
      pendingDataInsertRef.current = false;
      const nextValue = event.target.value;
      const nextStart = event.target.selectionStart ?? nextValue.length;
      const nextEnd = event.target.selectionEnd ?? nextStart;
      selectionRef.current = { start: nextStart, end: nextEnd, hasFocused: true };
      setCursor(nextStart);
      setActiveIndex(0);
      setDismissedKey(null);
      if (fromDataInsert) {
        onChange(nextValue, { fromDataInsert: true });
      } else {
        onChange(nextValue);
      }
    },
  };

  return (
    <div className={styles.suggestAnchor}>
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
      {isOpen ? (
        <ExpressionSuggestions
          id={listboxId}
          suggestions={suggestions}
          activeIndex={clampedActiveIndex}
          onHover={setActiveIndex}
          onSelect={selectSuggestion}
        />
      ) : null}
    </div>
  );
}
