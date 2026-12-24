"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  getWorkflowExpressionFieldsAction,
  type ExpressionFieldsActionResult,
} from "@/app/w/workflow-actions";
import type { ExpressionFieldsResponse, WorkflowGraph } from "@/lib/workflow-types";

export const EXPRESSION_FIELDS_DEBOUNCE_MS = 400;

export type LoadExpressionFieldsFn = (
  workspaceSlug: string,
  workflowId: string,
  graph: WorkflowGraph,
  nodeId: string,
) => Promise<ExpressionFieldsActionResult>;

export interface UseExpressionFieldsOptions {
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  nodeId?: string | null;
  loadFields?: LoadExpressionFieldsFn;
  debounceMs?: number;
}

/**
 * Loads static expression field shapes for the open step 400 ms after the graph changes.
 * Ignores late responses, preserves the last good answer for the same step on failure, and
 * surfaces no error to the user.
 */
export function useExpressionFields({
  workspaceSlug,
  workflowId,
  graph,
  nodeId,
  loadFields = getWorkflowExpressionFieldsAction,
  debounceMs = EXPRESSION_FIELDS_DEBOUNCE_MS,
}: UseExpressionFieldsOptions): ExpressionFieldsResponse | null {
  const [state, setState] = useState<{ nodeId: string; fields: ExpressionFieldsResponse } | null>(
    null,
  );
  const seqRef = useRef(0);
  const loadFieldsRef = useRef(loadFields);
  useEffect(() => {
    loadFieldsRef.current = loadFields;
  }, [loadFields]);

  const graphSignature = useMemo(() => (graph ? JSON.stringify(graph) : ""), [graph]);
  const graphRef = useRef(graph);
  useEffect(() => {
    graphRef.current = graph;
  }, [graph]);

  useEffect(() => {
    if (!workspaceSlug || !workflowId || !nodeId || !graphSignature) {
      seqRef.current += 1;
      return;
    }

    const seq = ++seqRef.current;
    const timer = setTimeout(() => {
      const currentGraph = graphRef.current;
      if (!currentGraph || seq !== seqRef.current) {
        return;
      }
      void loadFieldsRef
        .current(workspaceSlug, workflowId, currentGraph, nodeId)
        .then((res) => {
          if (seq !== seqRef.current) {
            return;
          }
          if (res.ok) {
            setState({ nodeId, fields: res.fields });
          }
          // On failure: keep last good answer and show no error.
        })
        .catch(() => {
          // Ignore network failures; keep last good answer.
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [debounceMs, graphSignature, nodeId, workflowId, workspaceSlug]);

  if (!nodeId || state?.nodeId !== nodeId) {
    return null;
  }
  return state.fields;
}
