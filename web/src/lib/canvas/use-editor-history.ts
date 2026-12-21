"use client";

import { useCallback, useRef, useState } from "react";
import {
  EMPTY_HISTORY,
  MAX_HISTORY_STEPS,
  UpdateStepCommand,
  mergeUpdateStepCommands,
  pushHistory,
  redoHistory,
  replaceTopHistory,
  undoHistory,
  type EditorCommand,
  type HistoryState,
} from "@/lib/canvas/history";
import type { WorkflowGraph } from "@/lib/workflow-types";

export const DEFAULT_MERGE_WINDOW_MS = 1000;

export interface UseEditorHistoryOptions {
  maxSteps?: number;
  mergeWindowMs?: number;
  now?: () => number;
}

export interface UseEditorHistoryResult {
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
  execute: (graph: WorkflowGraph, command: EditorCommand) => WorkflowGraph;
  undo: (graph: WorkflowGraph) => { graph: WorkflowGraph; command: EditorCommand } | null;
  redo: (graph: WorkflowGraph) => { graph: WorkflowGraph; command: EditorCommand } | null;
  clear: () => void;
}

export function useEditorHistory(options: UseEditorHistoryOptions = {}): UseEditorHistoryResult {
  const maxSteps = options.maxSteps ?? MAX_HISTORY_STEPS;
  const mergeWindowMs = options.mergeWindowMs ?? DEFAULT_MERGE_WINDOW_MS;
  const getNow = options.now ?? Date.now;

  const [history, setHistory] = useState<HistoryState>(EMPTY_HISTORY);
  const historyRef = useRef<HistoryState>(EMPTY_HISTORY);
  const lastMergeRef = useRef<{ key: string; at: number } | null>(null);

  const execute = useCallback(
    (graph: WorkflowGraph, command: EditorCommand): WorkflowGraph => {
      const nextGraph = command.apply(graph);
      const current = historyRef.current;
      const now = getNow();

      let nextHistory: HistoryState;
      if (command instanceof UpdateStepCommand && command.mergeKey) {
        const top = current.undoStack[current.undoStack.length - 1];
        const lastMerge = lastMergeRef.current;
        if (
          top instanceof UpdateStepCommand &&
          top.mergeKey === command.mergeKey &&
          lastMerge !== null &&
          lastMerge.key === command.mergeKey &&
          now - lastMerge.at <= mergeWindowMs
        ) {
          nextHistory = replaceTopHistory(current, mergeUpdateStepCommands(top, command));
        } else {
          nextHistory = pushHistory(current, command, maxSteps);
        }
        lastMergeRef.current = { key: command.mergeKey, at: now };
      } else {
        nextHistory = pushHistory(current, command, maxSteps);
        lastMergeRef.current = null;
      }

      historyRef.current = nextHistory;
      setHistory(nextHistory);
      return nextGraph;
    },
    [getNow, maxSteps, mergeWindowMs],
  );

  const undo = useCallback((graph: WorkflowGraph) => {
    const result = undoHistory(historyRef.current, graph);
    if (!result) {
      return null;
    }
    lastMergeRef.current = null;
    historyRef.current = result.state;
    setHistory(result.state);
    return { graph: result.graph, command: result.command };
  }, []);

  const redo = useCallback((graph: WorkflowGraph) => {
    const result = redoHistory(historyRef.current, graph);
    if (!result) {
      return null;
    }
    lastMergeRef.current = null;
    historyRef.current = result.state;
    setHistory(result.state);
    return { graph: result.graph, command: result.command };
  }, []);

  const clear = useCallback(() => {
    lastMergeRef.current = null;
    historyRef.current = EMPTY_HISTORY;
    setHistory(EMPTY_HISTORY);
  }, []);

  const undoLabel =
    history.undoStack.length > 0 ? history.undoStack[history.undoStack.length - 1]!.label : null;
  const redoLabel =
    history.redoStack.length > 0 ? history.redoStack[history.redoStack.length - 1]!.label : null;

  return {
    canUndo: history.undoStack.length > 0,
    canRedo: history.redoStack.length > 0,
    undoLabel,
    redoLabel,
    execute,
    undo,
    redo,
    clear,
  };
}
