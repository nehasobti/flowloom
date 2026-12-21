"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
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

export interface ExpressionInputProps {
  id?: string;
  className?: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  placeholder?: string;
  multiline?: boolean;
  rows?: number;
  spellCheck?: boolean;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  sources: SuggestionSources;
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
}: ExpressionInputProps) {
  const listboxId = useId();
  const fieldRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);

  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState<number>(value.length);
  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedKey, setDismissedKey] = useState<string | null>(null);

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
  }, [value]);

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
    pendingCursorRef.current = applied.cursor;
    setCursor(applied.cursor);
    setActiveIndex(0);
    setDismissedKey(null);
    onChange(applied.text);
  };

  const syncCursor = (target: HTMLInputElement | HTMLTextAreaElement) => {
    const nextCursor = target.selectionStart ?? target.value.length;
    setCursor(nextCursor);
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

  const sharedProps = {
    id,
    className,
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
    },
    onBlur: () => {
      setFocused(false);
    },
    onClick: (event: React.MouseEvent<HTMLInputElement | HTMLTextAreaElement>) => {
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
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const nextValue = event.target.value;
      const nextCursor = event.target.selectionStart ?? nextValue.length;
      setCursor(nextCursor);
      setActiveIndex(0);
      setDismissedKey(null);
      onChange(nextValue);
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
