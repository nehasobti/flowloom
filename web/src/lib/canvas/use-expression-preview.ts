"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  previewExpressionsAction,
  type PreviewExpressionsActionResult,
} from "@/app/w/workflow-actions";
import { hasUnclosedExpression } from "@/lib/canvas/expression-text";

export const EXPRESSION_PREVIEW_DEBOUNCE_MS = 400;

export type PreviewExpressionsFn = (
  workspaceSlug: string,
  workflowId: string,
  runId: string,
  nodeId: string,
  texts: string[],
) => Promise<PreviewExpressionsActionResult>;

export interface PreviewEntry {
  id: string;
  text: string;
  blocked?: boolean;
}

export type FieldPreviewState =
  | { kind: "ok"; value: unknown }
  | { kind: "error"; message: string }
  | { kind: "no_run" }
  | { kind: "none" };

export interface UseExpressionPreviewOptions {
  workspaceSlug?: string;
  workflowId?: string;
  runId?: string | null;
  nodeId: string;
  hasSampleRunForNode?: boolean;
  preview?: PreviewExpressionsFn;
  debounceMs?: number;
}

function isPreviewEligible(entry: PreviewEntry): boolean {
  return !entry.blocked && entry.text.includes("{{") && !hasUnclosedExpression(entry.text);
}

export function useExpressionPreview(
  entries: readonly PreviewEntry[],
  options: UseExpressionPreviewOptions,
): ReadonlyMap<string, FieldPreviewState> {
  const {
    workspaceSlug,
    workflowId,
    runId,
    nodeId,
    hasSampleRunForNode = Boolean(runId),
    preview = previewExpressionsAction,
    debounceMs = EXPRESSION_PREVIEW_DEBOUNCE_MS,
  } = options;

  const eligibleEntries = useMemo(() => entries.filter(isPreviewEligible), [entries]);
  const canQueryServer = Boolean(workspaceSlug && workflowId && runId && hasSampleRunForNode);

  const signature = useMemo(() => {
    if (!canQueryServer || eligibleEntries.length === 0) {
      return "";
    }
    return `${workspaceSlug}\u0002${workflowId}\u0002${runId}\u0002${nodeId}\u0002${eligibleEntries
      .map((entry) => `${entry.id}\u0000${entry.text}`)
      .join("\u0001")}`;
  }, [canQueryServer, eligibleEntries, nodeId, runId, workflowId, workspaceSlug]);

  const [fetched, setFetched] = useState<{
    runId: string | null;
    nodeId: string;
    notFound: boolean;
    items: ReadonlyMap<string, { text: string; state: FieldPreviewState }>;
  }>({ runId: null, nodeId: "", notFound: false, items: new Map() });

  const previewRef = useRef(preview);
  useEffect(() => {
    previewRef.current = preview;
  }, [preview]);

  const entriesRef = useRef(eligibleEntries);
  useEffect(() => {
    entriesRef.current = eligibleEntries;
  }, [eligibleEntries]);

  const requestIdRef = useRef(0);

  useEffect(() => {
    if (signature.length === 0 || !workspaceSlug || !workflowId || !runId) {
      requestIdRef.current += 1;
      return;
    }

    const snapshot = entriesRef.current;
    const requestId = ++requestIdRef.current;
    const timer = setTimeout(() => {
      void previewRef
        .current(
          workspaceSlug,
          workflowId,
          runId,
          nodeId,
          snapshot.map((entry) => entry.text),
        )
        .then((res) => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          if (!res.ok) {
            setFetched({
              runId,
              nodeId,
              notFound: res.kind === "not_found",
              items: new Map(),
            });
            return;
          }
          const next = new Map<string, { text: string; state: FieldPreviewState }>();
          for (let i = 0; i < snapshot.length; i++) {
            const entry = snapshot[i]!;
            const item = res.results[i];
            if (!item) {
              continue;
            }
            next.set(entry.id, {
              text: entry.text,
              state: item.ok
                ? { kind: "ok", value: item.value }
                : { kind: "error", message: item.message },
            });
          }
          setFetched({ runId, nodeId, notFound: false, items: next });
        })
        .catch(() => {
          if (requestId !== requestIdRef.current) {
            return;
          }
          setFetched({ runId, nodeId, notFound: false, items: new Map() });
        });
    }, debounceMs);

    return () => {
      clearTimeout(timer);
    };
  }, [debounceMs, nodeId, runId, signature, workflowId, workspaceSlug]);

  return useMemo(() => {
    const result = new Map<string, FieldPreviewState>();
    for (const entry of eligibleEntries) {
      if (!canQueryServer) {
        result.set(entry.id, { kind: "no_run" });
        continue;
      }
      if (fetched.runId === runId && fetched.nodeId === nodeId && fetched.notFound) {
        result.set(entry.id, { kind: "no_run" });
        continue;
      }
      if (fetched.runId === runId && fetched.nodeId === nodeId) {
        const record = fetched.items.get(entry.id);
        if (record && record.text === entry.text) {
          result.set(entry.id, record.state);
          continue;
        }
      }
      result.set(entry.id, { kind: "none" });
    }
    return result;
  }, [canQueryServer, eligibleEntries, fetched, nodeId, runId]);
}
