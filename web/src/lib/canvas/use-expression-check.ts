"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  validateExpressionsAction,
  type ValidateExpressionsActionResult,
} from "@/app/w/workflow-actions";
import { hasUnclosedExpression } from "@/lib/canvas/step-settings";
import type { ExpressionSyntaxError } from "@/lib/workflow-types";

export const EXPRESSION_CHECK_DEBOUNCE_MS = 400;

export type ValidateExpressionsFn = (texts: string[]) => Promise<ValidateExpressionsActionResult>;

export function shouldCheckExpressionText(text: string): boolean {
  return text.includes("{{") && !hasUnclosedExpression(text);
}

export interface UseExpressionCheckOptions {
  enabled?: boolean;
  validate?: ValidateExpressionsFn;
  debounceMs?: number;
}

export function useExpressionCheck(
  text: string,
  options: UseExpressionCheckOptions = {},
): ExpressionSyntaxError | null {
  const {
    enabled = true,
    validate = validateExpressionsAction,
    debounceMs = EXPRESSION_CHECK_DEBOUNCE_MS,
  } = options;

  const eligible = enabled && shouldCheckExpressionText(text);
  const [checked, setChecked] = useState<{
    text: string;
    error: ExpressionSyntaxError | null;
  }>({ text: "", error: null });

  const validateRef = useRef(validate);
  useEffect(() => {
    validateRef.current = validate;
  }, [validate]);

  const requestIdRef = useRef(0);

  useEffect(() => {
    if (!eligible) {
      requestIdRef.current += 1;
      return;
    }

    const requestId = ++requestIdRef.current;
    const timer = setTimeout(() => {
      void validateRef
        .current([text])
        .then((res) => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          if (!res.ok) {
            setChecked({ text, error: null });
            return;
          }
          const firstError = res.results[0]?.errors[0] ?? null;
          setChecked({ text, error: firstError });
        })
        .catch(() => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          setChecked({ text, error: null });
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [debounceMs, eligible, text]);

  if (!eligible || checked.text !== text) {
    return null;
  }
  return checked.error;
}

export interface ExpressionCheckEntry {
  id: string;
  text: string;
}

export function useExpressionChecks(
  entries: readonly ExpressionCheckEntry[],
  options: UseExpressionCheckOptions = {},
): ReadonlyMap<string, ExpressionSyntaxError> {
  const {
    enabled = true,
    validate = validateExpressionsAction,
    debounceMs = EXPRESSION_CHECK_DEBOUNCE_MS,
  } = options;

  const eligibleEntries = useMemo(
    () => (enabled ? entries.filter((entry) => shouldCheckExpressionText(entry.text)) : []),
    [enabled, entries],
  );

  const signature = useMemo(
    () => eligibleEntries.map((entry) => `${entry.id}\u0000${entry.text}`).join("\u0001"),
    [eligibleEntries],
  );

  const [checked, setChecked] = useState<
    ReadonlyMap<string, { text: string; error: ExpressionSyntaxError | null }>
  >(() => new Map());

  const validateRef = useRef(validate);
  useEffect(() => {
    validateRef.current = validate;
  }, [validate]);

  const entriesRef = useRef(eligibleEntries);
  useEffect(() => {
    entriesRef.current = eligibleEntries;
  }, [eligibleEntries]);

  const requestIdRef = useRef(0);

  useEffect(() => {
    if (signature.length === 0) {
      requestIdRef.current += 1;
      return;
    }

    const snapshot = entriesRef.current;
    const requestId = ++requestIdRef.current;
    const timer = setTimeout(() => {
      void validateRef
        .current(snapshot.map((entry) => entry.text))
        .then((res) => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          const next = new Map<string, { text: string; error: ExpressionSyntaxError | null }>();
          if (res.ok) {
            for (let i = 0; i < snapshot.length; i++) {
              const entry = snapshot[i]!;
              const firstError = res.results[i]?.errors[0] ?? null;
              next.set(entry.id, { text: entry.text, error: firstError });
            }
          }
          setChecked(next);
        })
        .catch(() => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          setChecked(new Map());
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [debounceMs, signature]);

  return useMemo(() => {
    const active = new Map<string, ExpressionSyntaxError>();
    for (const entry of eligibleEntries) {
      const record = checked.get(entry.id);
      if (record && record.text === entry.text && record.error) {
        active.set(entry.id, record.error);
      }
    }
    return active;
  }, [checked, eligibleEntries]);
}
