"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SaveWorkflowDraftActionResult } from "@/app/w/workflow-actions";
import type { SaveWorkflowDraftInput, WorkflowGraph, WorkflowResponse } from "@/lib/workflow-types";

export const AUTOSAVE_DEBOUNCE_MS = 800;
export const SAVED_INDICATOR_MS = 2_000;

export type AutosaveStatus = "idle" | "dirty" | "saving" | "saved" | "error" | "conflict";

export interface DraftPayload {
  name: string;
  graph: WorkflowGraph;
}

export interface UseDraftAutosaveOptions {
  enabled: boolean;
  workspaceSlug: string;
  workflowId: string;
  initialRevision: number;
  initialDraft: DraftPayload;
  saveDraft: (
    workspaceSlug: string,
    workflowId: string,
    input: SaveWorkflowDraftInput,
  ) => Promise<SaveWorkflowDraftActionResult>;
  onSaved: (workflow: WorkflowResponse) => void;
  onUnauthorized: () => void;
}

export interface UseDraftAutosaveReturn {
  status: AutosaveStatus;
  revision: number;
  getRevision: () => number;
  getStatus: () => AutosaveStatus;
  markChanged: (draft: DraftPayload, options?: { force?: boolean }) => void;
  flush: () => Promise<boolean>;
  retry: () => Promise<boolean>;
}

export function useDraftAutosave({
  enabled,
  workspaceSlug,
  workflowId,
  initialRevision,
  initialDraft,
  saveDraft,
  onSaved,
  onUnauthorized,
}: UseDraftAutosaveOptions): UseDraftAutosaveReturn {
  const [status, setStatus] = useState<AutosaveStatus>("idle");
  const [revision, setRevision] = useState<number>(initialRevision);

  const enabledRef = useRef(enabled);
  const revisionRef = useRef(initialRevision);
  const latestDraftRef = useRef<DraftPayload>(initialDraft);
  const dirtyRef = useRef(false);
  const conflictRef = useRef(false);
  const inFlightPromiseRef = useRef<Promise<boolean> | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedFadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const saveDraftRef = useRef(saveDraft);
  const onSavedRef = useRef(onSaved);
  const onUnauthorizedRef = useRef(onUnauthorized);

  useEffect(() => {
    enabledRef.current = enabled;
    saveDraftRef.current = saveDraft;
    onSavedRef.current = onSaved;
    onUnauthorizedRef.current = onUnauthorized;
  }, [enabled, onSaved, onUnauthorized, saveDraft]);

  const clearDebounce = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
  }, []);

  const clearSavedFade = useCallback(() => {
    if (savedFadeTimerRef.current !== null) {
      clearTimeout(savedFadeTimerRef.current);
      savedFadeTimerRef.current = null;
    }
  }, []);

  const runSaveLoop = useCallback(async (): Promise<boolean> => {
    if (conflictRef.current) {
      return false;
    }
    if (inFlightPromiseRef.current) {
      return inFlightPromiseRef.current;
    }

    const loopPromise = (async (): Promise<boolean> => {
      while (dirtyRef.current && !conflictRef.current) {
        const snapshot = latestDraftRef.current;
        dirtyRef.current = false;
        clearSavedFade();
        if (mountedRef.current) {
          setStatus("saving");
        }

        let result: SaveWorkflowDraftActionResult;
        try {
          result = await saveDraftRef.current(workspaceSlug, workflowId, {
            name: snapshot.name,
            revision: revisionRef.current,
            graph: snapshot.graph,
          });
        } catch {
          result = { ok: false, kind: "unavailable" };
        }

        if (!result.ok) {
          if (result.kind === "unauthorized") {
            dirtyRef.current = true;
            onUnauthorizedRef.current();
            return false;
          }
          if (result.kind === "conflict") {
            conflictRef.current = true;
            dirtyRef.current = false;
            clearDebounce();
            if (mountedRef.current) {
              setStatus("conflict");
            }
            return false;
          }
          dirtyRef.current = true;
          if (mountedRef.current) {
            setStatus("error");
          }
          return false;
        }

        revisionRef.current = result.workflow.revision;
        if (mountedRef.current) {
          setRevision(result.workflow.revision);
          onSavedRef.current(result.workflow);
        }
      }

      if (mountedRef.current && !conflictRef.current) {
        setStatus("saved");
        clearSavedFade();
        savedFadeTimerRef.current = setTimeout(() => {
          savedFadeTimerRef.current = null;
          if (mountedRef.current) {
            setStatus((current) => (current === "saved" ? "idle" : current));
          }
        }, SAVED_INDICATOR_MS);
      }
      return true;
    })();

    inFlightPromiseRef.current = loopPromise;
    try {
      return await loopPromise;
    } finally {
      inFlightPromiseRef.current = null;
    }
  }, [clearDebounce, clearSavedFade, workflowId, workspaceSlug]);

  const markChanged = useCallback(
    (draft: DraftPayload, options?: { force?: boolean }) => {
      if ((!enabledRef.current && !options?.force) || conflictRef.current) {
        return;
      }
      latestDraftRef.current = draft;
      dirtyRef.current = true;
      clearSavedFade();

      if (inFlightPromiseRef.current) {
        // Already saving; the loop will immediately pick up the queued change.
        return;
      }

      setStatus("dirty");
      clearDebounce();
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        void runSaveLoop();
      }, AUTOSAVE_DEBOUNCE_MS);
    },
    [clearDebounce, clearSavedFade, runSaveLoop],
  );

  const flush = useCallback(async (): Promise<boolean> => {
    if (conflictRef.current) {
      return false;
    }
    clearDebounce();
    if (inFlightPromiseRef.current) {
      const firstOk = await inFlightPromiseRef.current;
      if (!firstOk) {
        return false;
      }
    }
    if (dirtyRef.current) {
      return runSaveLoop();
    }
    return true;
  }, [clearDebounce, runSaveLoop]);

  const retry = useCallback(async (): Promise<boolean> => {
    if (conflictRef.current) {
      return false;
    }
    clearDebounce();
    dirtyRef.current = true;
    return runSaveLoop();
  }, [clearDebounce, runSaveLoop]);

  useEffect(() => {
    if (!enabled) {
      return;
    }
    const shouldWarn = status === "dirty" || status === "saving" || status === "error";
    if (!shouldWarn) {
      return;
    }
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [enabled, status]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearDebounce();
      clearSavedFade();
    };
  }, [clearDebounce, clearSavedFade]);

  const getRevision = useCallback(() => revisionRef.current, []);
  const getStatus = useCallback((): AutosaveStatus => {
    if (conflictRef.current) {
      return "conflict";
    }
    return status;
  }, [status]);

  return {
    status,
    revision,
    getRevision,
    getStatus,
    markChanged,
    flush,
    retry,
  };
}
