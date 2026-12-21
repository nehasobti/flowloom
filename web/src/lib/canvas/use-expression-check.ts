"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  checkExpressionsAction,
  validateExpressionsAction,
  type ValidateExpressionsActionResult,
} from "@/app/w/workflow-actions";
import { hasUnclosedExpression } from "@/lib/canvas/step-settings";
import type { ExpressionSyntaxError, WorkflowGraph } from "@/lib/workflow-types";

export const EXPRESSION_CHECK_DEBOUNCE_MS = 400;

export type ValidateExpressionsFn = (texts: string[]) => Promise<ValidateExpressionsActionResult>;
export type CheckExpressionsFn = (
  workspaceSlug: string,
  workflowId: string,
  graph: WorkflowGraph,
  nodeId: string,
  texts: string[],
) => Promise<ValidateExpressionsActionResult>;

export interface WorkflowCheckContext {
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  nodeId?: string;
  checkWorkflow?: CheckExpressionsFn;
}

export function shouldCheckExpressionText(text: string): boolean {
  return text.includes("{{") && !hasUnclosedExpression(text);
}

export interface UseExpressionCheckOptions extends WorkflowCheckContext {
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
    validate,
    workspaceSlug,
    workflowId,
    graph,
    nodeId,
    checkWorkflow = checkExpressionsAction,
    debounceMs = EXPRESSION_CHECK_DEBOUNCE_MS,
  } = options;

  const useWorkflowCheck = Boolean(!validate && workspaceSlug && workflowId && graph && nodeId);
  const effectiveValidate: ValidateExpressionsFn = useMemo(() => {
    if (validate) {
      return validate;
    }
    if (workspaceSlug && workflowId && graph && nodeId) {
      return (texts: string[]) => checkWorkflow(workspaceSlug, workflowId, graph, nodeId, texts);
    }
    return validateExpressionsAction;
  }, [checkWorkflow, graph, nodeId, validate, workflowId, workspaceSlug]);

  const contextTag = useWorkflowCheck ? `${workspaceSlug}:${workflowId}:${nodeId}` : "syntax";
  const eligible = enabled && shouldCheckExpressionText(text);
  const [checked, setChecked] = useState<{
    text: string;
    contextTag: string;
    error: ExpressionSyntaxError | null;
  }>({ text: "", contextTag: "", error: null });

  const validateRef = useRef(effectiveValidate);
  useEffect(() => {
    validateRef.current = effectiveValidate;
  }, [effectiveValidate]);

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
            setChecked({ text, contextTag, error: null });
            return;
          }
          const firstError = res.results[0]?.errors[0] ?? null;
          setChecked({ text, contextTag, error: firstError });
        })
        .catch(() => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          setChecked({ text, contextTag, error: null });
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [contextTag, debounceMs, eligible, graph, text]);

  if (!eligible || checked.text !== text || checked.contextTag !== contextTag) {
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
    validate,
    workspaceSlug,
    workflowId,
    graph,
    nodeId,
    checkWorkflow = checkExpressionsAction,
    debounceMs = EXPRESSION_CHECK_DEBOUNCE_MS,
  } = options;

  const effectiveValidate: ValidateExpressionsFn = useMemo(() => {
    if (validate) {
      return validate;
    }
    if (workspaceSlug && workflowId && graph && nodeId) {
      return (texts: string[]) => checkWorkflow(workspaceSlug, workflowId, graph, nodeId, texts);
    }
    return validateExpressionsAction;
  }, [checkWorkflow, graph, nodeId, validate, workflowId, workspaceSlug]);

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

  const validateRef = useRef(effectiveValidate);
  useEffect(() => {
    validateRef.current = effectiveValidate;
  }, [effectiveValidate]);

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
  }, [debounceMs, graph, signature]);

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
