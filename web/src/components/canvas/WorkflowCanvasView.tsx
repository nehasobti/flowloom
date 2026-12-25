"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  getViewportForBounds,
  useEdgesState,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type NodeTypes,
} from "@xyflow/react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type DragEvent,
  type RefObject,
} from "react";
import { listNodeTypesAction } from "@/app/w/node-type-actions";
import {
  getRunAction,
  listRunsAction,
  startRunAction,
  startStepTestAction,
} from "@/app/w/run-actions";
import {
  getWorkflowVersionAction,
  listExpressionFunctionsAction,
  listWorkflowVersionsAction,
  publishWorkflowAction,
  saveWorkflowDraftAction,
} from "@/app/w/workflow-actions";
import { Button } from "@/components/Button";
import { isElementFocusable } from "@/lib/focus-trap";
import { canonicalizeJson } from "@/lib/canvas/canonical-json";
import { canConnect, isValidGraphConnection } from "@/lib/canvas/connection-rules";
import {
  buildEditorActions,
  findMatchingAction,
  type EditorActionContext,
} from "@/lib/canvas/command-registry";
import {
  DEFAULT_NODE_HEIGHT,
  DEFAULT_NODE_WIDTH,
  GRID_SIZE,
  addNodeToGraph,
  computeNewNodePosition,
  computePositionMoves,
  duplicateNodeInGraph,
  edgeIdentityKey,
  findAutoConnectEdge,
  hasFreeOutput,
  hasTriggerNode,
  snapPositionToGrid,
  type NodeBoxSize,
} from "@/lib/canvas/editor-commands";
import {
  AddEdgeCommand,
  AddNodesCommand,
  BatchCommand,
  MoveNodesCommand,
  ReplaceGraphCommand,
  UpdateStepCommand,
  deleteSelectionCommand,
  removeNodesCommand,
  renameStepCommand,
  type EditorCommand,
} from "@/lib/canvas/history";
import { getLastAttemptByNodeId } from "@/lib/canvas/data-fields";
import { graphToFlow, NODE_TYPE_META, type FlowWorkflowNode } from "@/lib/canvas/graph-to-flow";
import { applyRunToFlow } from "@/lib/canvas/run-to-flow";
import { recordRecentStep } from "@/lib/canvas/step-preferences";
import { dedupeServerNodeErrors } from "@/lib/canvas/step-settings";
import { collectSchemaSettingsProblems, type ParameterSchema } from "@/lib/canvas/parameter-schema";
import { useDraftAutosave } from "@/lib/canvas/use-draft-autosave";
import { useEditorHistory } from "@/lib/canvas/use-editor-history";
import { useRunPolling } from "@/lib/canvas/use-run-polling";
import { useStepTests } from "@/lib/canvas/use-step-tests";
import type { NodeTypeDescriptor } from "@/lib/node-types";
import { setThemePreference } from "@/lib/theme-preference";
import {
  hasManualTrigger as checkHasManualTrigger,
  hasRunnableTrigger as checkHasRunnableTrigger,
  hasWebhookTrigger as checkHasWebhookTrigger,
  isRunTerminal,
  type RunDetailResponse,
  type RunSummaryResponse,
} from "@/lib/run-types";
import type {
  ExpressionFunctionInfo,
  GraphErrorResponse,
  PublishedWorkflowInfo,
  WorkflowGraph,
  WorkflowNodePosition,
  WorkflowNodeType,
  WorkflowResponse,
  WorkflowVersionDetail,
} from "@/lib/workflow-types";
import { AddStepPanel, NODE_DRAG_MIME } from "./AddStepPanel";
import { CanvasEditorContext } from "./CanvasEditorContext";
import { CanvasTopBar } from "./CanvasTopBar";
import { CommandPalette } from "./CommandPalette";
import { PublishDialog, type PublishDialogSubmitResult } from "./PublishDialog";
import { RestoreVersionDialog } from "./RestoreVersionDialog";
import { RunResultsPanel } from "./RunResultsPanel";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { StepSettingsPanel } from "./StepSettingsPanel";
import { StepTestPollers } from "./StepTestPollers";
import { VersionBanner } from "./VersionBanner";
import { WorkflowNodeCard } from "./WorkflowNodeCard";
import styles from "./WorkflowCanvas.module.css";

const NODE_TYPES: NodeTypes = {
  workflowNode: WorkflowNodeCard,
};

const AUTO_FIT_MIN_ZOOM = 0.6;
const AUTO_FIT_MAX_ZOOM = 1;
const AUTO_FIT_PADDING_PX = 64;
const MINIMAP_MIN_PANE_WIDTH = 720;

const FIT_VIEW_OPTIONS = {
  padding: `${AUTO_FIT_PADDING_PX}px`,
  maxZoom: AUTO_FIT_MAX_ZOOM,
  duration: 0,
} as const;

interface CanvasControllerBridge {
  getCenterFlowPosition: () => WorkflowNodePosition;
  screenToFlow: (pos: { x: number; y: number }) => WorkflowNodePosition;
  focusNode: (nodeId: string) => void;
  panIntoViewIfOffscreen: (pos: WorkflowNodePosition) => void;
  getMeasuredSizes: () => Map<string, NodeBoxSize>;
  fitToScreen: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

interface CanvasAutoFitProps {
  containerRef: RefObject<HTMLDivElement | null>;
  userMovedRef: RefObject<boolean>;
  isEmpty: boolean;
  hasResultsPanel: boolean;
  fitTriggerKey?: string;
  onFirstFitDone: () => void;
  bridgeRef: RefObject<CanvasControllerBridge | null>;
}

function CanvasAutoFit({
  containerRef,
  userMovedRef,
  isEmpty,
  hasResultsPanel,
  fitTriggerKey = "draft",
  onFirstFitDone,
  bridgeRef,
}: CanvasAutoFitProps) {
  const nodesInitialized = useNodesInitialized();
  const {
    fitView,
    getNodes,
    getNodesBounds,
    getViewport,
    setViewport,
    setCenter,
    screenToFlowPosition,
    zoomIn,
    zoomOut,
  } = useReactFlow<FlowWorkflowNode>();

  useEffect(() => {
    bridgeRef.current = {
      getCenterFlowPosition: () => {
        const container = containerRef.current;
        if (!container) {
          return { x: 160, y: 160 };
        }
        const rect = container.getBoundingClientRect();
        const center = screenToFlowPosition({
          x: rect.left + rect.width / 2,
          y: rect.top + rect.height / 2,
        });
        return {
          x: Math.round(center.x - DEFAULT_NODE_WIDTH / 2),
          y: Math.round(center.y - DEFAULT_NODE_HEIGHT / 2),
        };
      },
      screenToFlow: (pos) => {
        const flowPos = screenToFlowPosition(pos);
        return snapPositionToGrid({
          x: flowPos.x - DEFAULT_NODE_WIDTH / 2,
          y: flowPos.y - DEFAULT_NODE_HEIGHT / 2,
        });
      },
      focusNode: (nodeId) => {
        const target = getNodes().find((n) => n.id === nodeId);
        if (!target) {
          return;
        }
        const w = target.measured?.width ?? DEFAULT_NODE_WIDTH;
        const h = target.measured?.height ?? DEFAULT_NODE_HEIGHT;
        void setCenter(target.position.x + w / 2, target.position.y + h / 2, {
          zoom: 0.9,
          duration: 200,
        });
      },
      panIntoViewIfOffscreen: (pos) => {
        const container = containerRef.current;
        if (!container) {
          return;
        }
        const rect = container.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) {
          return;
        }
        const vp = getViewport();
        const margin = 32;
        const left = pos.x * vp.zoom + vp.x;
        const top = pos.y * vp.zoom + vp.y;
        const right = (pos.x + DEFAULT_NODE_WIDTH) * vp.zoom + vp.x;
        const bottom = (pos.y + DEFAULT_NODE_HEIGHT) * vp.zoom + vp.y;

        let dx = 0;
        let dy = 0;
        if (right > rect.width - margin) {
          dx = rect.width - margin - right;
        } else if (left < margin) {
          dx = margin - left;
        }
        if (bottom > rect.height - margin) {
          dy = rect.height - margin - bottom;
        } else if (top < margin) {
          dy = margin - top;
        }
        if (dx !== 0 || dy !== 0) {
          void setViewport({ x: vp.x + dx, y: vp.y + dy, zoom: vp.zoom }, { duration: 150 });
        }
      },
      getMeasuredSizes: () => {
        const sizes = new Map<string, NodeBoxSize>();
        for (const n of getNodes()) {
          if (n.measured?.width && n.measured?.height) {
            sizes.set(n.id, { width: n.measured.width, height: n.measured.height });
          }
        }
        return sizes;
      },
      fitToScreen: () => {
        void fitView(FIT_VIEW_OPTIONS);
      },
      zoomIn: () => {
        void zoomIn({ duration: 150 });
      },
      zoomOut: () => {
        void zoomOut({ duration: 150 });
      },
    };
    return () => {
      bridgeRef.current = null;
    };
  }, [
    bridgeRef,
    containerRef,
    fitView,
    getNodes,
    getViewport,
    screenToFlowPosition,
    setCenter,
    setViewport,
    zoomIn,
    zoomOut,
  ]);

  const fitIfAllowed = useCallback(
    (markDone: boolean) => {
      if (userMovedRef.current) {
        if (markDone) {
          onFirstFitDone();
        }
        return;
      }

      const container = containerRef.current;
      const currentNodes = getNodes();
      if (container && currentNodes.length > 0) {
        const rect = container.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const bounds = getNodesBounds(currentNodes);
          const fitted = getViewportForBounds(
            bounds,
            rect.width,
            rect.height,
            0.2,
            AUTO_FIT_MAX_ZOOM,
            `${AUTO_FIT_PADDING_PX}px`,
          );
          if (fitted.zoom < AUTO_FIT_MIN_ZOOM) {
            const x = AUTO_FIT_PADDING_PX - bounds.x * AUTO_FIT_MIN_ZOOM;
            const y = rect.height / 2 - (bounds.y + bounds.height / 2) * AUTO_FIT_MIN_ZOOM;
            void setViewport({ x, y, zoom: AUTO_FIT_MIN_ZOOM }, { duration: 0 }).finally(() => {
              if (markDone) {
                onFirstFitDone();
              }
            });
            return;
          }
        }
      }

      void fitView(FIT_VIEW_OPTIONS).finally(() => {
        if (markDone) {
          onFirstFitDone();
        }
      });
    },
    [containerRef, fitView, getNodes, getNodesBounds, onFirstFitDone, setViewport, userMovedRef],
  );

  useEffect(() => {
    if (isEmpty) {
      onFirstFitDone();
      return;
    }
    if (!nodesInitialized) {
      return;
    }
    let cancelled = false;
    const frameId = requestAnimationFrame(() => {
      if (!cancelled) {
        fitIfAllowed(true);
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
    };
  }, [fitIfAllowed, isEmpty, nodesInitialized, onFirstFitDone]);

  useEffect(() => {
    if (isEmpty || !nodesInitialized) {
      return;
    }
    let cancelled = false;
    const frameId = requestAnimationFrame(() => {
      if (!cancelled) {
        fitIfAllowed(false);
      }
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frameId);
    };
  }, [fitIfAllowed, fitTriggerKey, hasResultsPanel, isEmpty, nodesInitialized]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || isEmpty || !nodesInitialized || typeof ResizeObserver === "undefined") {
      return;
    }
    let frameId: number | null = null;
    const observer = new ResizeObserver(() => {
      if (userMovedRef.current) {
        return;
      }
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
      frameId = requestAnimationFrame(() => {
        frameId = null;
        fitIfAllowed(false);
      });
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      if (frameId !== null) {
        cancelAnimationFrame(frameId);
      }
    };
  }, [containerRef, fitIfAllowed, isEmpty, nodesInitialized, userMovedRef]);

  return null;
}

function subscribeNoop(): () => void {
  return () => {};
}

function getServerIsMac(): boolean {
  return false;
}

function getClientIsMac(): boolean {
  if (typeof navigator === "undefined") {
    return false;
  }
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

export function isEditableFocusTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
    return true;
  }
  return Boolean(
    target.closest(
      '[role="dialog"], [role="menu"], [aria-label="Step settings"], [aria-label="Run results"]',
    ),
  );
}

export interface WorkflowCanvasViewProps {
  workspaceId: string;
  workspaceSlug: string;
  workflow: WorkflowResponse;
  canRun: boolean;
  initialNodeTypes?: readonly NodeTypeDescriptor[] | null;
  initialRuns?: RunSummaryResponse[];
  initialRunId?: string | null;
  initialRunDetail?: RunDetailResponse | null;
  initialVersionDetail?: WorkflowVersionDetail | null;
  initialVersionNotice?: string | null;
}

export function WorkflowCanvasView({
  workspaceId,
  workspaceSlug,
  workflow,
  canRun,
  initialNodeTypes = null,
  initialRuns = [],
  initialRunId = null,
  initialRunDetail = null,
  initialVersionDetail = null,
  initialVersionNotice = null,
}: WorkflowCanvasViewProps) {
  const router = useRouter();

  const [draftName] = useState<string>(workflow.name);
  const [draftGraph, setDraftGraph] = useState<WorkflowGraph>(workflow.graph);
  const draftGraphRef = useRef<WorkflowGraph>(workflow.graph);
  const [historyRevision, setHistoryRevision] = useState(0);
  const [draftErrors, setDraftErrors] = useState<GraphErrorResponse[]>(workflow.errors);
  const [publishedInfo, setPublishedInfo] = useState<PublishedWorkflowInfo | null>(
    workflow.published ?? null,
  );
  const [publishedGraphCanonical, setPublishedGraphCanonical] = useState<string | null>(() =>
    workflow.published && !workflow.published.hasUnpublishedChanges
      ? canonicalizeJson(workflow.graph)
      : null,
  );
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versionsRefreshKey, setVersionsRefreshKey] = useState(0);
  const [activeVersion, setActiveVersion] = useState<WorkflowVersionDetail | null>(
    initialRunId ? null : initialVersionDetail,
  );
  const [restoreDialogOpen, setRestoreDialogOpen] = useState(false);
  const versionRequestSeqRef = useRef(0);

  const [runs, setRuns] = useState<RunSummaryResponse[]>(initialRuns);
  const [activeRunId, setActiveRunId] = useState<string | null>(initialRunId);
  const [selectedRunNodeId, setSelectedRunNodeId] = useState<string | null>(null);
  const [runPopoverOpen, setRunPopoverOpen] = useState(false);
  const [addStepOpen, setAddStepOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [stepFocusRequest, setStepFocusRequest] = useState<{
    nodeId: string;
    seq: number;
  } | null>(null);
  const stepFocusSeqRef = useRef(0);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const restoreFocusRafRef = useRef<number | null>(null);
  const isMac = useSyncExternalStore(subscribeNoop, getClientIsMac, getServerIsMac);
  const [startingRun, setStartingRun] = useState(false);
  const [startRunError, setStartRunError] = useState<string | null>(null);
  const [showMiniMap, setShowMiniMap] = useState(false);
  const [connectingFrom, setConnectingFrom] = useState<{
    source: string;
    sourceOutput: string;
  } | null>(null);
  const [panelFormError, setPanelFormError] = useState<{
    nodeId: string;
    message: string;
  } | null>(null);
  const [expressionFunctions, setExpressionFunctions] = useState<ExpressionFunctionInfo[]>([]);
  const [sampleRun, setSampleRun] = useState<RunDetailResponse | null>(null);
  const [nodeTypes, setNodeTypes] = useState<readonly NodeTypeDescriptor[] | null>(
    initialNodeTypes,
  );
  const [loadingNodeTypes, setLoadingNodeTypes] = useState(false);
  const [canvasNotice, setCanvasNotice] = useState<string | null>(initialVersionNotice);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  const showCanvasNotice = useCallback((message: string) => {
    setCanvasNotice(message);
    if (noticeTimerRef.current !== null) {
      clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = setTimeout(() => {
      noticeTimerRef.current = null;
      setCanvasNotice(null);
    }, 4000);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void listExpressionFunctionsAction()
      .then((res) => {
        if (!cancelled && res.ok) {
          setExpressionFunctions(res.functions);
        }
      })
      .catch(() => {
        // Degrade gracefully: roots, step names, and sample fields still work.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleUnauthorized = useCallback(() => {
    router.replace("/auth/clear-session");
  }, [router]);

  const handleRetryLoadNodeTypes = useCallback(async () => {
    setLoadingNodeTypes(true);
    try {
      const result = await listNodeTypesAction();
      if (!result.ok) {
        if (result.unauthorized) {
          handleUnauthorized();
        }
        return;
      }
      setNodeTypes(result.nodeTypes);
    } finally {
      setLoadingNodeTypes(false);
    }
  }, [handleUnauthorized]);

  const handleDraftSaved = useCallback((saved: WorkflowResponse) => {
    setDraftErrors(saved.errors);
    if (saved.published !== undefined) {
      setPublishedInfo(saved.published);
      if (saved.published && !saved.published.hasUnpublishedChanges) {
        setPublishedGraphCanonical(canonicalizeJson(saved.graph));
      }
    }
  }, []);

  const inRunView = activeRunId !== null;
  const inVersionView = activeVersion !== null;
  const autosaveEnabled = canRun && !inRunView && !inVersionView;

  const {
    status: autosaveStatus,
    revision,
    getRevision,
    getStatus: getAutosaveStatus,
    markChanged,
    flush: flushAutosave,
    retry: retryAutosave,
  } = useDraftAutosave({
    enabled: autosaveEnabled,
    workspaceSlug,
    workflowId: workflow.id,
    initialRevision: workflow.revision,
    initialDraft: { name: workflow.name, graph: workflow.graph },
    saveDraft: saveWorkflowDraftAction,
    onSaved: handleDraftSaved,
    onUnauthorized: handleUnauthorized,
  });

  const isEditable = canRun && !inRunView && !inVersionView && autosaveStatus !== "conflict";

  const {
    stepTestsByNodeId,
    testStartSeqByNodeId,
    startingNodeIds: stepTestStartingNodeIds,
    activePolls: activeStepPolls,
    applyPollUpdate: applyStepTestPollUpdate,
    clearStaleStepTests,
    runStepTest,
  } = useStepTests({
    workspaceId,
    workflowId: workflow.id,
    startStepTest: startStepTestAction,
    onFlushAutosave: flushAutosave,
    onUnauthorized: handleUnauthorized,
  });

  const {
    canUndo,
    canRedo,
    undoLabel,
    redoLabel,
    execute: executeHistoryCommand,
    undo: undoHistoryCommand,
    redo: redoHistoryCommand,
  } = useEditorHistory();

  const schemasByType = useMemo(() => {
    const map = new Map<WorkflowNodeType, ParameterSchema>();
    if (nodeTypes) {
      for (const desc of nodeTypes) {
        if (desc.parameters) {
          map.set(desc.type, desc.parameters);
        }
      }
    }
    return map;
  }, [nodeTypes]);

  const settingsProblemsMap = useMemo(() => {
    const map = collectSchemaSettingsProblems(draftGraph.nodes, schemasByType);
    if (!inRunView && panelFormError) {
      const targetNode = draftGraph.nodes.find((n) => n.id === panelFormError.nodeId);
      if (targetNode && !map.has(panelFormError.nodeId)) {
        map.set(panelFormError.nodeId, {
          nodeId: panelFormError.nodeId,
          nodeName: targetNode.name,
          firstMessage: panelFormError.message,
          fields: { _form: panelFormError.message },
        });
      }
    }
    return map;
  }, [draftGraph.nodes, inRunView, panelFormError, schemasByType]);
  const settingsProblemsList = useMemo(
    () => Array.from(settingsProblemsMap.values()),
    [settingsProblemsMap],
  );
  const visibleDraftErrors = useMemo(
    () => dedupeServerNodeErrors(draftErrors, settingsProblemsMap),
    [draftErrors, settingsProblemsMap],
  );
  const displayedGraph = activeVersion ? activeVersion.graph : draftGraph;
  const displayedErrors = useMemo(
    () => (activeVersion ? [] : visibleDraftErrors),
    [activeVersion, visibleDraftErrors],
  );
  const baseFlow = useMemo(
    () => graphToFlow(displayedGraph, displayedErrors),
    [displayedErrors, displayedGraph],
  );
  const runnableTriggerPresent = useMemo(() => checkHasRunnableTrigger(draftGraph), [draftGraph]);
  const isWebhookOnlyTrigger = useMemo(
    () => !checkHasManualTrigger(draftGraph) && checkHasWebhookTrigger(draftGraph),
    [draftGraph],
  );
  const hasAnyWebhookTrigger = useMemo(
    () => draftGraph.nodes.some((node) => Boolean(NODE_TYPE_META[node.type].isWebhook)),
    [draftGraph.nodes],
  );
  const triggerPresent = useMemo(() => hasTriggerNode(draftGraph), [draftGraph]);

  const effectivePublishedInfo = useMemo<PublishedWorkflowInfo | null>(() => {
    if (!publishedInfo) {
      return null;
    }
    const hasUnpublishedChanges =
      publishedGraphCanonical !== null
        ? canonicalizeJson(draftGraph) !== publishedGraphCanonical
        : publishedInfo.hasUnpublishedChanges ||
          autosaveStatus === "dirty" ||
          autosaveStatus === "saving";
    if (hasUnpublishedChanges === publishedInfo.hasUnpublishedChanges) {
      return publishedInfo;
    }
    return {
      ...publishedInfo,
      hasUnpublishedChanges,
    };
  }, [autosaveStatus, draftGraph, publishedGraphCanonical, publishedInfo]);

  const refreshRunsList = useCallback(async () => {
    const result = await listRunsAction(workspaceId, workflow.id);
    if (result.kind === "unauthorized") {
      handleUnauthorized();
      return;
    }
    if (result.kind === "ok") {
      setRuns(result.runs);
    }
  }, [handleUnauthorized, workflow.id, workspaceId]);

  const handleRunTerminal = useCallback(() => {
    void refreshRunsList();
  }, [refreshRunsList]);

  const {
    run: activeRun,
    loading: runLoading,
    error: pollError,
    timedOut: pollTimedOut,
  } = useRunPolling({
    workspaceId,
    workflowId: workflow.id,
    runId: activeRunId,
    initialRun: initialRunDetail,
    fetchRun: getRunAction,
    onUnauthorized: handleUnauthorized,
    onTerminal: handleRunTerminal,
  });

  const runFlow = useMemo(
    () => applyRunToFlow(baseFlow, activeRunId ? activeRun : null, selectedRunNodeId),
    [activeRun, activeRunId, baseFlow, selectedRunNodeId],
  );

  const styledNodes = useMemo(() => {
    return runFlow.nodes.map((node) => {
      let className = node.className;
      if (connectingFrom && isEditable) {
        const valid = isValidGraphConnection(draftGraph, {
          source: connectingFrom.source,
          sourceOutput: connectingFrom.sourceOutput,
          target: node.id,
        });
        if (!valid && node.id !== connectingFrom.source) {
          className = styles.invalidConnectTarget;
        }
      }
      return {
        ...node,
        data: {
          ...node.data,
          needsSetup: inVersionView ? false : settingsProblemsMap.has(node.id),
        },
        draggable: isEditable,
        connectable: isEditable,
        selectable: isEditable || inRunView || inVersionView,
        className,
      };
    });
  }, [
    connectingFrom,
    draftGraph,
    inRunView,
    inVersionView,
    isEditable,
    runFlow.nodes,
    settingsProblemsMap,
  ]);

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowWorkflowNode>(styledNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(runFlow.edges);

  useEffect(() => {
    setNodes((prev) => {
      const prevById = new Map(prev.map((node) => [node.id, node]));
      return styledNodes.map((next) => {
        const existing = prevById.get(next.id);
        return existing
          ? {
              ...next,
              measured: existing.measured,
              selected: existing.selected,
            }
          : next;
      });
    });
  }, [setNodes, styledNodes]);

  useEffect(() => {
    setEdges((prev) => {
      const selectedIds = new Set(prev.filter((e) => e.selected).map((e) => e.id));
      return runFlow.edges.map((edge) => ({
        ...edge,
        selectable: isEditable,
        selected: selectedIds.has(edge.id),
      }));
    });
  }, [isEditable, runFlow.edges, setEdges]);

  const isEmpty = displayedGraph.nodes.length === 0;
  const containerRef = useRef<HTMLDivElement>(null);
  const bridgeRef = useRef<CanvasControllerBridge | null>(null);
  const userMovedRef = useRef(false);
  const [readyToShow, setReadyToShow] = useState(isEmpty);

  const execute = useCallback(
    (command: EditorCommand, selectNodeId?: string) => {
      if (!isEditable) {
        return;
      }
      userMovedRef.current = true;
      const nextGraph = executeHistoryCommand(draftGraphRef.current, command);
      draftGraphRef.current = nextGraph;
      setDraftGraph(nextGraph);
      markChanged({ name: draftName, graph: nextGraph });
      if (selectNodeId) {
        requestAnimationFrame(() => {
          setNodes((prev) =>
            prev.map((n) => ({
              ...n,
              selected: n.id === selectNodeId,
            })),
          );
        });
      }
    },
    [draftName, executeHistoryCommand, isEditable, markChanged, setNodes],
  );

  const applyUndoOrRedoGraph = useCallback(
    (nextGraph: WorkflowGraph) => {
      userMovedRef.current = true;
      draftGraphRef.current = nextGraph;
      setDraftGraph(nextGraph);
      setHistoryRevision((n) => n + 1);
      markChanged({ name: draftName, graph: nextGraph });
      const validIds = new Set(nextGraph.nodes.map((n) => n.id));
      setNodes((prev) =>
        prev.map((n) => (n.selected && !validIds.has(n.id) ? { ...n, selected: false } : n)),
      );
      setPanelFormError(null);
    },
    [draftName, markChanged, setNodes],
  );

  const handleUndo = useCallback(() => {
    if (!isEditable) {
      return;
    }
    const result = undoHistoryCommand(draftGraphRef.current);
    if (!result) {
      return;
    }
    applyUndoOrRedoGraph(result.graph);
  }, [applyUndoOrRedoGraph, isEditable, undoHistoryCommand]);

  const handleRedo = useCallback(() => {
    if (!isEditable) {
      return;
    }
    const result = redoHistoryCommand(draftGraphRef.current);
    if (!result) {
      return;
    }
    applyUndoOrRedoGraph(result.graph);
  }, [applyUndoOrRedoGraph, isEditable, redoHistoryCommand]);

  const handleAddStep = useCallback(
    (type: WorkflowNodeType, explicitPosition?: WorkflowNodePosition) => {
      if (!isEditable) {
        return;
      }
      if ((type === "manualTrigger" || type === "webhookTrigger") && triggerPresent) {
        return;
      }
      const currentGraph = draftGraphRef.current;
      const selectedNodes = nodes.filter((n) => n.selected);
      const selectedNodeId = selectedNodes.length === 1 ? (selectedNodes[0]?.id ?? null) : null;
      const selectedNode = selectedNodeId
        ? (currentGraph.nodes.find((n) => n.id === selectedNodeId) ?? null)
        : null;

      const basePos =
        explicitPosition ??
        computeNewNodePosition(currentGraph, {
          selectedNodeId,
          viewportCenter: bridgeRef.current?.getCenterFlowPosition() ?? { x: 160, y: 160 },
          nodeSizes: bridgeRef.current?.getMeasuredSizes(),
        });

      const descriptor = nodeTypes?.find((entry) => entry.type === type);
      const { graph: withNode, node } = addNodeToGraph(
        currentGraph,
        type,
        basePos,
        undefined,
        descriptor?.defaultName,
      );
      const autoEdge =
        explicitPosition === undefined
          ? findAutoConnectEdge(withNode, selectedNodeId, node.id)
          : null;

      const command: EditorCommand = autoEdge
        ? new BatchCommand(
            [
              new AddNodesCommand([node], "Add step"),
              new AddEdgeCommand(autoEdge, "Connect steps"),
            ],
            "Add step",
          )
        : new AddNodesCommand([node], "Add step");

      execute(command, node.id);
      recordRecentStep(type);

      if (
        explicitPosition === undefined &&
        selectedNode !== null &&
        !NODE_TYPE_META[type].isTrigger &&
        autoEdge === null &&
        !hasFreeOutput(currentGraph, selectedNode.id)
      ) {
        showCanvasNotice(`No free output on ${selectedNode.name}`);
      }

      if (explicitPosition === undefined) {
        requestAnimationFrame(() => {
          bridgeRef.current?.panIntoViewIfOffscreen(node.position);
        });
      }
    },
    [execute, isEditable, nodeTypes, nodes, showCanvasNotice, triggerPresent],
  );

  const handleDuplicateNode = useCallback(
    (nodeId: string) => {
      if (!isEditable) {
        return;
      }
      const duplicated = duplicateNodeInGraph(draftGraphRef.current, nodeId);
      if (!duplicated) {
        return;
      }
      execute(new AddNodesCommand([duplicated.node], "Duplicate step"), duplicated.node.id);
    },
    [execute, isEditable],
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      if (!isEditable) {
        return;
      }
      execute(removeNodesCommand(draftGraphRef.current, [nodeId], "Delete step"));
    },
    [execute, isEditable],
  );

  const handleRenameNode = useCallback(
    (nodeId: string, name: string) => {
      if (!isEditable) {
        return;
      }
      const command = renameStepCommand(draftGraphRef.current, nodeId, name);
      if (command) {
        execute(command);
      }
    },
    [execute, isEditable],
  );

  const handleUpdateNodeParameters = useCallback(
    (nodeId: string, parameters: Record<string, unknown>, options?: { merge?: boolean }) => {
      if (!isEditable) {
        return;
      }
      const existing = draftGraphRef.current.nodes.find((n) => n.id === nodeId);
      if (!existing) {
        return;
      }
      if (JSON.stringify(existing.parameters) === JSON.stringify(parameters)) {
        return;
      }
      execute(
        new UpdateStepCommand(
          nodeId,
          { name: existing.name, parameters: existing.parameters },
          { name: existing.name, parameters },
          "Change settings",
          options?.merge === false ? undefined : `settings:${nodeId}`,
        ),
      );
    },
    [execute, isEditable],
  );

  const clearNodeSelection = useCallback(() => {
    setNodes((prev) => prev.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setPanelFormError(null);
  }, [setNodes]);

  const handleFormErrorChange = useCallback((nodeId: string, firstError: string | null) => {
    setPanelFormError((prev) => {
      if (firstError === null) {
        return prev?.nodeId === nodeId ? null : prev;
      }
      if (prev?.nodeId === nodeId && prev.message === firstError) {
        return prev;
      }
      return { nodeId, message: firstError };
    });
  }, []);

  const singleSelectedNode = useMemo(() => {
    if (inRunView) {
      return null;
    }
    const selected = nodes.filter((n) => n.selected);
    if (selected.length !== 1) {
      return null;
    }
    const targetId = selected[0]?.id;
    return targetId ? (displayedGraph.nodes.find((n) => n.id === targetId) ?? null) : null;
  }, [displayedGraph.nodes, inRunView, nodes]);

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!isEditable || !connection.source || !connection.target) {
        return;
      }
      const sourceOutput = connection.sourceHandle ?? "main";
      const edge = {
        source: connection.source,
        sourceOutput,
        target: connection.target,
      };
      const check = canConnect(draftGraphRef.current, edge);
      if (!check.valid) {
        return;
      }
      execute(new AddEdgeCommand(edge, "Connect steps"));
    },
    [execute, isEditable],
  );

  const isValidConnection = useCallback(
    (connection: Edge | Connection) => {
      if (!isEditable || !connection.source || !connection.target) {
        return false;
      }
      return isValidGraphConnection(draftGraph, {
        source: connection.source,
        sourceOutput: connection.sourceHandle ?? "main",
        target: connection.target,
      });
    },
    [draftGraph, isEditable],
  );

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!isEditable) {
        return;
      }
      if (event.dataTransfer.types.includes(NODE_DRAG_MIME)) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "copy";
      }
    },
    [isEditable],
  );

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (!isEditable) {
        return;
      }
      const rawType = event.dataTransfer.getData(NODE_DRAG_MIME) as WorkflowNodeType | "";
      if (!rawType) {
        return;
      }
      event.preventDefault();
      const pos = bridgeRef.current?.screenToFlow({ x: event.clientX, y: event.clientY }) ?? {
        x: 160,
        y: 160,
      };
      handleAddStep(rawType, pos);
    },
    [handleAddStep, isEditable],
  );

  const persistDraggedPositions = useCallback(
    (draggedNodes: FlowWorkflowNode[]) => {
      if (!isEditable || draggedNodes.length === 0) {
        return;
      }
      const updates = new Map<string, WorkflowNodePosition>();
      for (const n of draggedNodes) {
        updates.set(n.id, n.position);
      }
      const moves = computePositionMoves(draftGraphRef.current, updates);
      if (moves.length > 0) {
        execute(new MoveNodesCommand(moves, "Move step"));
      }
    },
    [execute, isEditable],
  );

  const cancelPendingFocusRestore = useCallback(() => {
    if (restoreFocusRafRef.current !== null) {
      cancelAnimationFrame(restoreFocusRafRef.current);
      restoreFocusRafRef.current = null;
    }
  }, []);

  useEffect(() => cancelPendingFocusRestore, [cancelPendingFocusRestore]);

  const capturePreviousFocus = useCallback(() => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      previousFocusRef.current = document.activeElement;
    }
  }, []);

  const restorePreviousFocus = useCallback(() => {
    cancelPendingFocusRestore();
    const prev = previousFocusRef.current;
    previousFocusRef.current = null;
    restoreFocusRafRef.current = requestAnimationFrame(() => {
      restoreFocusRafRef.current = null;
      if (isElementFocusable(prev)) {
        prev.focus();
      } else {
        containerRef.current?.focus();
      }
    });
  }, [cancelPendingFocusRestore]);

  const openCommandPalette = useCallback(() => {
    cancelPendingFocusRestore();
    capturePreviousFocus();
    setAddStepOpen(false);
    setShortcutsOpen(false);
    setPaletteOpen(true);
  }, [cancelPendingFocusRestore, capturePreviousFocus]);

  const closeCommandPalette = useCallback(
    (options?: { restoreFocus?: boolean }) => {
      setPaletteOpen(false);
      if (options?.restoreFocus !== false) {
        restorePreviousFocus();
      }
    },
    [restorePreviousFocus],
  );

  const toggleCommandPalette = useCallback(() => {
    if (paletteOpen) {
      closeCommandPalette({ restoreFocus: true });
    } else {
      openCommandPalette();
    }
  }, [closeCommandPalette, openCommandPalette, paletteOpen]);

  const openShortcutsDialog = useCallback(() => {
    cancelPendingFocusRestore();
    if (!paletteOpen) {
      capturePreviousFocus();
    }
    setAddStepOpen(false);
    setPaletteOpen(false);
    setShortcutsOpen(true);
  }, [cancelPendingFocusRestore, capturePreviousFocus, paletteOpen]);

  const closeShortcutsDialog = useCallback(() => {
    setShortcutsOpen(false);
    restorePreviousFocus();
  }, [restorePreviousFocus]);

  const handleStepFocusHandled = useCallback((seq: number) => {
    setStepFocusRequest((prev) => (prev && prev.seq === seq ? null : prev));
  }, []);

  const handleOpenStep = useCallback(
    (nodeId: string) => {
      userMovedRef.current = true;
      if (inRunView) {
        setSelectedRunNodeId(nodeId);
      } else {
        setNodes((prev) => prev.map((n) => ({ ...n, selected: n.id === nodeId })));
      }
      stepFocusSeqRef.current += 1;
      setStepFocusRequest({ nodeId, seq: stepFocusSeqRef.current });
      bridgeRef.current?.focusNode(nodeId);
    },
    [inRunView, setNodes],
  );

  const handleDeleteSelection = useCallback(() => {
    if (!isEditable) {
      return;
    }
    const selectedNodeIds = nodes.filter((n) => n.selected).map((n) => n.id);
    const selectedEdgeKeys = edges
      .filter((e) => e.selected)
      .map((e) =>
        edgeIdentityKey({
          source: e.source,
          sourceOutput: e.sourceHandle ?? "main",
          target: e.target,
        }),
      );
    if (selectedNodeIds.length > 0 || selectedEdgeKeys.length > 0) {
      const command = deleteSelectionCommand(
        draftGraphRef.current,
        selectedNodeIds,
        selectedEdgeKeys,
      );
      if (command) {
        execute(command);
      }
    }
  }, [edges, execute, isEditable, nodes]);

  const handleSafeNavigate = useCallback(
    async (href: string) => {
      if (canRun && !inRunView) {
        const flushed = await flushAutosave();
        if (!flushed) {
          showCanvasNotice("Couldn't save your latest changes. Retry saving before leaving.");
          return;
        }
      }
      router.push(href);
    },
    [canRun, flushAutosave, inRunView, router, showCanvasNotice],
  );

  const selectedNodeIds = useMemo(() => nodes.filter((n) => n.selected).map((n) => n.id), [nodes]);
  const selectedEdgeKeys = useMemo(
    () =>
      edges
        .filter((e) => e.selected)
        .map((e) =>
          edgeIdentityKey({
            source: e.source,
            sourceOutput: e.sourceHandle ?? "main",
            target: e.target,
          }),
        ),
    [edges],
  );
  const canDuplicateSelected = useMemo(() => {
    if (!isEditable || selectedNodeIds.length !== 1) {
      return false;
    }
    return duplicateNodeInGraph(draftGraph, selectedNodeIds[0]!) !== null;
  }, [draftGraph, isEditable, selectedNodeIds]);

  const canStartRun =
    canRun &&
    !inRunView &&
    !inVersionView &&
    autosaveStatus !== "conflict" &&
    visibleDraftErrors.length + settingsProblemsList.length === 0 &&
    runnableTriggerPresent;

  const publishProblemCount = visibleDraftErrors.length + settingsProblemsList.length;
  const publishDisabledReason =
    autosaveStatus === "conflict"
      ? "Edited elsewhere – Reload"
      : publishProblemCount > 0
        ? `Fix ${publishProblemCount} ${publishProblemCount === 1 ? "problem" : "problems"} first`
        : !triggerPresent
          ? "Add a trigger first"
          : effectivePublishedInfo !== null && !effectivePublishedInfo.hasUnpublishedChanges
            ? "No changes to publish"
            : null;

  const canPublish = canRun && !inRunView && !inVersionView && publishDisabledReason === null;

  const handleOpenPublishDialog = useCallback(() => {
    cancelPendingFocusRestore();
    capturePreviousFocus();
    setPublishDialogOpen(true);
  }, [cancelPendingFocusRestore, capturePreviousFocus]);

  const handleOpenPublishFromPalette = useCallback(() => {
    cancelPendingFocusRestore();
    setPublishDialogOpen(true);
  }, [cancelPendingFocusRestore]);

  const handlePublishWorkflow = useCallback(
    async (message: string | null): Promise<PublishDialogSubmitResult> => {
      const flushed = await flushAutosave();
      if (!flushed) {
        const isConflict = getAutosaveStatus() === "conflict";
        return {
          ok: false,
          code: isConflict ? "revision_conflict" : "unavailable",
          message: isConflict
            ? "Edited elsewhere – Reload"
            : "Couldn't save your latest changes. Retry saving before publishing.",
        };
      }
      const currentRevision = getRevision();
      const result = await publishWorkflowAction(
        workspaceSlug,
        workflow.id,
        currentRevision,
        message,
      );
      if (!result.ok) {
        if (result.kind === "unauthorized") {
          handleUnauthorized();
          return { ok: false, code: "unauthorized", message: "Please sign in again." };
        }
        return { ok: false, code: result.code, message: result.message };
      }

      const publishedGraph = draftGraphRef.current;
      const webhookNodeIds = publishedGraph.nodes
        .filter((node) => Boolean(NODE_TYPE_META[node.type].isWebhook))
        .map((node) => node.id);

      setPublishedInfo({
        versionNumber: result.published.versionNumber,
        publishedAt: result.published.publishedAt,
        publishedBy: result.published.publishedBy,
        hasUnpublishedChanges: false,
        webhookNodeIds,
      });
      setPublishedGraphCanonical(canonicalizeJson(publishedGraph));
      setVersionsRefreshKey((k) => k + 1);
      showCanvasNotice(`Version ${result.published.versionNumber} is live`);
      return { ok: true };
    },
    [
      flushAutosave,
      getAutosaveStatus,
      getRevision,
      handleUnauthorized,
      showCanvasNotice,
      workflow.id,
      workspaceSlug,
    ],
  );

  const handleFitView = useCallback(() => {
    bridgeRef.current?.fitToScreen();
  }, []);

  const handleZoomIn = useCallback(() => {
    userMovedRef.current = true;
    bridgeRef.current?.zoomIn();
  }, []);

  const handleZoomOut = useCallback(() => {
    userMovedRef.current = true;
    bridgeRef.current?.zoomOut();
  }, []);

  const handleOpenRunPopover = useCallback(() => {
    setStartRunError(null);
    setRunPopoverOpen(true);
  }, []);

  const handleOpenAddStep = useCallback(() => {
    setAddStepOpen(true);
  }, []);

  const handleNavigateWorkflows = useCallback(() => {
    void handleSafeNavigate(`/w/${encodeURIComponent(workspaceSlug)}`);
  }, [handleSafeNavigate, workspaceSlug]);

  const handleNavigateMembers = useCallback(() => {
    void handleSafeNavigate(`/w/${encodeURIComponent(workspaceSlug)}/members`);
  }, [handleSafeNavigate, workspaceSlug]);

  const actionContext = useMemo<EditorActionContext>(
    () => ({
      isEditable,
      canRun,
      inRunView,
      inVersionView,
      hasTrigger: triggerPresent,
      canStartRun,
      canPublish,
      publishDisabledReason,
      canUndo,
      canRedo,
      selectedNodeIds,
      selectedEdgeKeys,
      canDuplicateSelected,
      nodes: displayedGraph.nodes,
      nodeTypes,
      onAddStep: handleAddStep,
      onOpenAddStep: handleOpenAddStep,
      onOpenStep: handleOpenStep,
      onUndo: handleUndo,
      onRedo: handleRedo,
      onDuplicateNode: handleDuplicateNode,
      onDeleteSelection: handleDeleteSelection,
      onOpenRunPopover: handleOpenRunPopover,
      onOpenPublishDialog: handleOpenPublishFromPalette,
      onOpenVersions: () => {
        cancelPendingFocusRestore();
        setVersionsOpen(true);
      },
      onFitView: handleFitView,
      onZoomIn: handleZoomIn,
      onZoomOut: handleZoomOut,
      onSetTheme: setThemePreference,
      onNavigateWorkflows: handleNavigateWorkflows,
      onNavigateMembers: handleNavigateMembers,
      onOpenShortcuts: openShortcutsDialog,
      onToggleCommandPalette: toggleCommandPalette,
    }),
    [
      canDuplicateSelected,
      canPublish,
      publishDisabledReason,
      canRedo,
      canRun,
      canStartRun,
      canUndo,
      cancelPendingFocusRestore,
      displayedGraph.nodes,
      handleAddStep,
      handleDeleteSelection,
      handleDuplicateNode,
      handleFitView,
      handleNavigateMembers,
      handleNavigateWorkflows,
      handleOpenAddStep,
      handleOpenPublishFromPalette,
      handleOpenRunPopover,
      handleOpenStep,
      handleRedo,
      handleUndo,
      handleZoomIn,
      handleZoomOut,
      inRunView,
      inVersionView,
      isEditable,
      nodeTypes,
      openShortcutsDialog,
      selectedEdgeKeys,
      selectedNodeIds,
      toggleCommandPalette,
      triggerPresent,
    ],
  );

  const editorActions = useMemo(
    () =>
      buildEditorActions({
        canRun,
        inRunView,
        inVersionView,
        nodes: displayedGraph.nodes,
        nodeTypes,
      }),
    [canRun, displayedGraph.nodes, inRunView, inVersionView, nodeTypes],
  );

  // Single registry-driven keyboard handler for all editor shortcuts.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Do not intercept shortcuts while any modal dialog (e.g. ExpressionEditorDialog) is open
      // other than our own palette/shortcuts dialogs.
      if (!paletteOpen && !shortcutsOpen && document.querySelector('[aria-modal="true"]')) {
        return;
      }
      const matchOptions = {
        isMac,
        inEditable: isEditableFocusTarget(event.target),
        canvasHasFocus: Boolean(containerRef.current?.contains(document.activeElement)),
        addStepOpen,
        paletteOpen,
        shortcutsOpen,
      };
      const action = findMatchingAction(editorActions, event, matchOptions);
      if (!action) {
        if (event.repeat) {
          const repeatedAction = findMatchingAction(
            editorActions,
            {
              key: event.key,
              ctrlKey: event.ctrlKey,
              metaKey: event.metaKey,
              shiftKey: event.shiftKey,
              altKey: event.altKey,
              repeat: false,
            },
            matchOptions,
          );
          if (repeatedAction?.shortcut?.combos.some((c) => c.mod)) {
            event.preventDefault();
          }
        }
        return;
      }
      const isModShortcut = Boolean(action.shortcut?.combos.some((c) => c.mod));
      if (action.enabled(actionContext)) {
        event.preventDefault();
        event.stopPropagation();
        action.run(actionContext);
      } else if (isModShortcut) {
        event.preventDefault();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => document.removeEventListener("keydown", handleKeyDown, true);
  }, [actionContext, addStepOpen, editorActions, isMac, paletteOpen, shortcutsOpen]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === "undefined") {
      return;
    }
    const updateMiniMap = () => {
      const width = container.getBoundingClientRect().width;
      setShowMiniMap(width >= MINIMAP_MIN_PANE_WIDTH);
    };
    updateMiniMap();
    const observer = new ResizeObserver(updateMiniMap);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const handleFirstFitDone = useCallback(() => {
    setReadyToShow(true);
  }, []);

  const markUserMoved = useCallback(() => {
    userMovedRef.current = true;
  }, []);

  const syncUrlParams = useCallback(
    (next: { runId: string | null; versionNumber: number | null }) => {
      if (typeof window === "undefined") {
        return;
      }
      const url = new URL(window.location.href);
      if (next.runId) {
        url.searchParams.set("run", next.runId);
        url.searchParams.delete("version");
      } else if (next.versionNumber !== null) {
        url.searchParams.set("version", String(next.versionNumber));
        url.searchParams.delete("run");
      } else {
        url.searchParams.delete("run");
        url.searchParams.delete("version");
      }
      window.history.replaceState(null, "", `${url.pathname}${url.search}`);
    },
    [],
  );

  useEffect(() => {
    if (!initialVersionNotice) {
      return;
    }
    syncUrlParams({ runId: initialRunId, versionNumber: null });
    const timer = setTimeout(() => {
      setCanvasNotice((current) => (current === initialVersionNotice ? null : current));
    }, 4000);
    return () => clearTimeout(timer);
  }, [initialRunId, initialVersionNotice, syncUrlParams]);

  const handleLoadVersions = useCallback(
    (before?: number | null) =>
      listWorkflowVersionsAction(workspaceSlug, workflow.id, { before: before ?? null }),
    [workflow.id, workspaceSlug],
  );

  const openVersionView = useCallback(
    async (versionNumber: number) => {
      if (canRun && !inRunView && !inVersionView) {
        const flushed = await flushAutosave();
        if (!flushed) {
          showCanvasNotice(
            "Couldn't save your latest changes. Retry saving before opening a version.",
          );
          return;
        }
      }
      const seq = ++versionRequestSeqRef.current;
      const res = await getWorkflowVersionAction(workspaceSlug, workflow.id, versionNumber);
      if (seq !== versionRequestSeqRef.current) {
        return;
      }
      if (!res.ok) {
        if (res.kind === "unauthorized") {
          handleUnauthorized();
          return;
        }
        showCanvasNotice(
          res.kind === "not_found"
            ? "Version not found. Showing the current draft."
            : "Couldn't load version. Try again in a moment.",
        );
        return;
      }
      setAddStepOpen(false);
      setRunPopoverOpen(false);
      setStartRunError(null);
      setActiveRunId(null);
      setSelectedRunNodeId(null);
      setNodes((prev) => prev.map((n) => (n.selected ? { ...n, selected: false } : n)));
      setPanelFormError(null);
      userMovedRef.current = false;
      setActiveVersion(res.version);
      syncUrlParams({ runId: null, versionNumber: res.version.versionNumber });
    },
    [
      canRun,
      flushAutosave,
      handleUnauthorized,
      inRunView,
      inVersionView,
      setNodes,
      showCanvasNotice,
      syncUrlParams,
      workflow.id,
      workspaceSlug,
    ],
  );

  const exitVersionView = useCallback(() => {
    versionRequestSeqRef.current += 1;
    setRestoreDialogOpen(false);
    setActiveVersion(null);
    setNodes((prev) => prev.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setPanelFormError(null);
    syncUrlParams({ runId: null, versionNumber: null });
  }, [setNodes, syncUrlParams]);

  useEffect(() => {
    if (!inVersionView) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (
        versionsOpen ||
        paletteOpen ||
        shortcutsOpen ||
        restoreDialogOpen ||
        singleSelectedNode !== null ||
        document.querySelector('[aria-modal="true"], [role="menu"]')
      ) {
        return;
      }
      event.preventDefault();
      exitVersionView();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [
    exitVersionView,
    inVersionView,
    paletteOpen,
    restoreDialogOpen,
    shortcutsOpen,
    singleSelectedNode,
    versionsOpen,
  ]);

  const isActiveVersionSameAsDraft = useMemo(() => {
    if (!activeVersion) {
      return false;
    }
    return canonicalizeJson(activeVersion.graph) === canonicalizeJson(draftGraph);
  }, [activeVersion, draftGraph]);

  const handleConfirmRestore = useCallback(async () => {
    if (!activeVersion || !canRun || getAutosaveStatus() === "conflict") {
      return;
    }
    const versionNumber = activeVersion.versionNumber;
    const prevGraph = draftGraphRef.current;
    const command = new ReplaceGraphCommand(
      prevGraph,
      activeVersion.graph,
      `Restore version ${versionNumber}`,
    );
    const nextGraph = executeHistoryCommand(prevGraph, command);
    draftGraphRef.current = nextGraph;
    setDraftGraph(nextGraph);
    setHistoryRevision((n) => n + 1);
    clearStaleStepTests(prevGraph, nextGraph);

    versionRequestSeqRef.current += 1;
    setActiveVersion(null);
    setNodes((prev) => prev.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setPanelFormError(null);
    syncUrlParams({ runId: null, versionNumber: null });

    markChanged({ name: draftName, graph: nextGraph }, { force: true });
    const saved = await flushAutosave();
    if (saved) {
      showCanvasNotice(`Version ${versionNumber} restored to your draft`);
    }
  }, [
    activeVersion,
    canRun,
    clearStaleStepTests,
    draftName,
    executeHistoryCommand,
    flushAutosave,
    getAutosaveStatus,
    markChanged,
    setNodes,
    showCanvasNotice,
    syncUrlParams,
  ]);

  const openRunView = useCallback(
    async (runId: string) => {
      if (canRun && !inRunView && !inVersionView) {
        const flushed = await flushAutosave();
        if (!flushed) {
          return;
        }
      }
      versionRequestSeqRef.current += 1;
      setActiveVersion(null);
      setRestoreDialogOpen(false);
      setAddStepOpen(false);
      setActiveRunId(runId);
      setSelectedRunNodeId(null);
      setRunPopoverOpen(false);
      setStartRunError(null);
      syncUrlParams({ runId, versionNumber: null });
    },
    [canRun, flushAutosave, inRunView, inVersionView, syncUrlParams],
  );

  const exitRunView = useCallback(() => {
    if (activeRun) {
      setSampleRun(activeRun);
    }
    setActiveRunId(null);
    setSelectedRunNodeId(null);
    syncUrlParams({ runId: null, versionNumber: null });
  }, [activeRun, syncUrlParams]);

  const handleStartRun = useCallback(
    async (payload: Record<string, unknown>) => {
      setStartingRun(true);
      setStartRunError(null);
      try {
        const flushed = await flushAutosave();
        if (!flushed) {
          setStartRunError("Couldn't save your latest changes. Retry saving before running.");
          return;
        }
        const result = await startRunAction(workspaceId, workflow.id, payload);
        if (result.kind === "unauthorized") {
          handleUnauthorized();
          return;
        }
        if (result.kind === "error") {
          setStartRunError(result.message);
          return;
        }
        setAddStepOpen(false);
        setActiveRunId(result.run.id);
        setSelectedRunNodeId(null);
        setRunPopoverOpen(false);
        syncUrlParams({ runId: result.run.id, versionNumber: null });
        void refreshRunsList();
      } finally {
        setStartingRun(false);
      }
    },
    [flushAutosave, handleUnauthorized, refreshRunsList, syncUrlParams, workflow.id, workspaceId],
  );

  const handleSelectErrorNode = useCallback(
    (nodeId: string) => {
      userMovedRef.current = true;
      setNodes((prev) => prev.map((n) => ({ ...n, selected: n.id === nodeId })));
      bridgeRef.current?.focusNode(nodeId);
    },
    [setNodes],
  );

  const editorContextValue = useMemo(
    () => ({
      canEdit: isEditable,
      hasTrigger: triggerPresent,
      onDuplicateNode: handleDuplicateNode,
      onDeleteNode: handleDeleteNode,
    }),
    [handleDeleteNode, handleDuplicateNode, isEditable, triggerPresent],
  );

  const effectiveSampleRun = activeRun ?? sampleRun;
  const activeRunIdRef = useRef<string | null>(activeRunId);
  useEffect(() => {
    activeRunIdRef.current = activeRunId;
  }, [activeRunId]);

  const latestFinishedRunId = useMemo(
    () => runs.find((r) => isRunTerminal(r.status))?.id ?? null,
    [runs],
  );

  const handleFetchSampleRun = useCallback(
    (runId: string) => getRunAction(workspaceId, workflow.id, runId),
    [workflow.id, workspaceId],
  );

  const handleSampleRunLoaded = useCallback((loaded: RunDetailResponse) => {
    if (activeRunIdRef.current !== null) {
      return;
    }
    setSampleRun(loaded);
  }, []);

  const sampleLastAttempts = useMemo(
    () => (effectiveSampleRun ? getLastAttemptByNodeId(effectiveSampleRun) : null),
    [effectiveSampleRun],
  );

  const nodeNames = useMemo(
    () => new Map(draftGraph.nodes.map((node) => [node.id, node.name])),
    [draftGraph.nodes],
  );

  const sampleOutputsByName = useMemo(() => {
    if (!sampleLastAttempts) {
      return null;
    }
    const map = new Map<string, Record<string, unknown>>();
    for (const step of sampleLastAttempts.values()) {
      if (step.output && typeof step.output === "object" && !Array.isArray(step.output)) {
        const currentName = nodeNames.get(step.nodeId) ?? step.name;
        map.set(currentName, step.output);
      }
    }
    return map;
  }, [nodeNames, sampleLastAttempts]);

  const sampleTrigger = useMemo(() => {
    if (!sampleLastAttempts) {
      return null;
    }
    for (const node of draftGraph.nodes) {
      if (NODE_TYPE_META[node.type].isTrigger) {
        const exec = sampleLastAttempts.get(node.id);
        if (exec?.output && typeof exec.output === "object" && !Array.isArray(exec.output)) {
          return exec.output;
        }
      }
    }
    return null;
  }, [draftGraph.nodes, sampleLastAttempts]);

  return (
    <div className={styles.canvasShell}>
      <CanvasTopBar
        workspaceSlug={workspaceSlug}
        workflowId={workflow.id}
        workflowName={draftName}
        revision={revision}
        publishedInfo={effectivePublishedInfo}
        activeVersionNumber={activeVersion?.versionNumber ?? null}
        versionsOpen={versionsOpen}
        versionsRefreshKey={versionsRefreshKey}
        onVersionsOpenChange={setVersionsOpen}
        loadVersions={handleLoadVersions}
        onSelectVersion={(versionNumber) => {
          void openVersionView(versionNumber);
        }}
        onUnauthorized={handleUnauthorized}
        errors={displayedErrors}
        nodeNames={nodeNames}
        settingsProblems={settingsProblemsList}
        autosaveStatus={autosaveStatus}
        onRetrySave={() => {
          void retryAutosave();
        }}
        onSelectErrorNode={handleSelectErrorNode}
        canRun={canRun}
        hasTrigger={runnableTriggerPresent}
        isWebhookTrigger={isWebhookOnlyTrigger}
        onOpenPublishDialog={handleOpenPublishDialog}
        runs={runs}
        activeRunId={activeRunId}
        activeRun={activeRun}
        runPopoverOpen={runPopoverOpen}
        startingRun={startingRun}
        startRunError={startRunError}
        onToggleRunPopover={() => {
          setStartRunError(null);
          setRunPopoverOpen((prev) => !prev);
        }}
        onCloseRunPopover={() => {
          setRunPopoverOpen(false);
          setStartRunError(null);
        }}
        onStartRun={handleStartRun}
        onSelectRun={(runId) => {
          void openRunView(runId);
        }}
        onOpenRunsDropdown={() => {
          void refreshRunsList();
        }}
        onExitRunView={exitRunView}
        canUndo={canUndo}
        canRedo={canRedo}
        undoLabel={undoLabel}
        redoLabel={redoLabel}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {activeVersion ? (
        <VersionBanner
          version={activeVersion}
          canEdit={canRun && autosaveStatus !== "conflict"}
          isSameAsDraft={isActiveVersionSameAsDraft}
          onRestore={() => {
            cancelPendingFocusRestore();
            capturePreviousFocus();
            setRestoreDialogOpen(true);
          }}
          onBackToDraft={exitVersionView}
        />
      ) : null}

      <div className={styles.canvasWorkspace}>
        <div className={styles.canvasArea}>
          <div
            ref={containerRef}
            className={`${styles.flowContainer} ${readyToShow ? styles.flowVisible : styles.flowHidden}`}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            tabIndex={0}
          >
            {isEditable ? (
              <AddStepPanel
                open={addStepOpen}
                hasTrigger={triggerPresent}
                nodeTypes={nodeTypes}
                loadingNodeTypes={loadingNodeTypes}
                onRetryLoad={() => {
                  void handleRetryLoadNodeTypes();
                }}
                onToggle={() => setAddStepOpen((prev) => !prev)}
                onClose={() => setAddStepOpen(false)}
                onAddStep={(type) => handleAddStep(type)}
              />
            ) : null}

            {canvasNotice ? (
              <div className={styles.canvasNotice} role="status" aria-live="polite">
                {canvasNotice}
              </div>
            ) : null}

            <CanvasEditorContext.Provider value={editorContextValue}>
              <ReactFlowProvider>
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  nodeTypes={NODE_TYPES}
                  nodesDraggable={isEditable}
                  nodesConnectable={isEditable}
                  elementsSelectable={isEditable || inRunView || inVersionView}
                  elevateNodesOnSelect={false}
                  elevateEdgesOnSelect={false}
                  snapToGrid={true}
                  snapGrid={[GRID_SIZE, GRID_SIZE]}
                  deleteKeyCode={null}
                  minZoom={0.2}
                  isValidConnection={isValidConnection}
                  onConnect={handleConnect}
                  onConnectStart={(_event, params) => {
                    if (isEditable && params.nodeId && params.handleType === "source") {
                      setConnectingFrom({
                        source: params.nodeId,
                        sourceOutput: params.handleId ?? "main",
                      });
                    }
                  }}
                  onConnectEnd={() => {
                    setConnectingFrom(null);
                  }}
                  onNodeDragStop={(_event, node, draggedNodes) => {
                    persistDraggedPositions(draggedNodes.length > 0 ? draggedNodes : [node]);
                  }}
                  onSelectionDragStop={(_event, draggedNodes) => {
                    persistDraggedPositions(draggedNodes);
                  }}
                  onNodeClick={(_event, node) => {
                    if (activeRunId) {
                      setSelectedRunNodeId(node.id);
                    }
                  }}
                  onMoveStart={(event) => {
                    if (event !== null) {
                      markUserMoved();
                    }
                  }}
                  proOptions={{ hideAttribution: true }}
                >
                  <CanvasAutoFit
                    containerRef={containerRef}
                    userMovedRef={userMovedRef}
                    isEmpty={isEmpty}
                    hasResultsPanel={activeRunId !== null}
                    fitTriggerKey={activeVersion ? `v-${activeVersion.versionNumber}` : "draft"}
                    onFirstFitDone={handleFirstFitDone}
                    bridgeRef={bridgeRef}
                  />
                  <Background
                    variant={BackgroundVariant.Dots}
                    gap={20}
                    size={1.5}
                    color="var(--color-border-strong)"
                  />
                  <Controls
                    showInteractive={false}
                    fitViewOptions={FIT_VIEW_OPTIONS}
                    onZoomIn={markUserMoved}
                    onZoomOut={markUserMoved}
                  />
                  {showMiniMap && displayedGraph.nodes.length >= 2 ? (
                    <MiniMap
                      pannable
                      zoomable
                      maskColor="rgb(11 13 18 / 0.14)"
                      nodeColor="var(--color-accent)"
                    />
                  ) : null}
                </ReactFlow>
              </ReactFlowProvider>
            </CanvasEditorContext.Provider>

            {isEmpty && !inRunView && !inVersionView ? (
              <div className={styles.emptyOverlay}>
                {isEditable ? (
                  <div className={styles.emptyCard}>
                    <h2 className={styles.emptyHintTitle}>Start with a trigger</h2>
                    <p className={styles.emptyHintText}>This workflow has no steps yet.</p>
                    <div className={styles.emptyCardActions}>
                      <Button
                        type="button"
                        variant="primary"
                        onClick={() => handleAddStep("manualTrigger")}
                      >
                        Manual trigger
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => handleAddStep("webhookTrigger")}
                      >
                        Webhook trigger
                      </Button>
                    </div>
                  </div>
                ) : (
                  <>
                    <p className={styles.emptyHintTitle}>This workflow has no steps yet.</p>
                    <p className={styles.emptyHintText}>
                      This workflow does not have any steps configured yet.
                    </p>
                  </>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {activeRunId ? (
          <RunResultsPanel
            run={activeRun}
            loading={runLoading}
            pollError={pollError}
            timedOut={pollTimedOut}
            selectedNodeId={selectedRunNodeId}
            onSelectNode={setSelectedRunNodeId}
            focusRequestSeq={
              stepFocusRequest && stepFocusRequest.nodeId === selectedRunNodeId
                ? stepFocusRequest.seq
                : 0
            }
            onFocusRequestHandled={handleStepFocusHandled}
          />
        ) : singleSelectedNode ? (
          <StepSettingsPanel
            key={
              activeVersion
                ? `v-${activeVersion.versionNumber}-${singleSelectedNode.id}`
                : singleSelectedNode.id
            }
            formResetKey={historyRevision}
            node={singleSelectedNode}
            allNodes={displayedGraph.nodes}
            editable={isEditable}
            versionReadOnly={inVersionView}
            parameterSchema={schemasByType.get(singleSelectedNode.type) ?? null}
            loadingNodeTypes={loadingNodeTypes}
            onRetryLoadNodeTypes={() => {
              void handleRetryLoadNodeTypes();
            }}
            serverParameterErrors={
              inVersionView || settingsProblemsMap.has(singleSelectedNode.id)
                ? []
                : visibleDraftErrors
                    .filter(
                      (err) =>
                        err.code === "PARAMETER_INVALID" && err.nodeId === singleSelectedNode.id,
                    )
                    .map((err) => err.message.trim())
                    .filter((msg) => msg.length > 0)
            }
            focusRequestSeq={
              stepFocusRequest && stepFocusRequest.nodeId === singleSelectedNode.id
                ? stepFocusRequest.seq
                : 0
            }
            onFocusRequestHandled={handleStepFocusHandled}
            workspaceSlug={workspaceSlug}
            workflowId={workflow.id}
            graph={displayedGraph}
            publishedInfo={effectivePublishedInfo}
            expressionFunctions={expressionFunctions}
            sampleRunId={inVersionView ? null : (effectiveSampleRun?.id ?? null)}
            hasSampleRunForNode={
              inVersionView ? false : Boolean(sampleLastAttempts?.has(singleSelectedNode.id))
            }
            sampleInput={
              inVersionView ? null : (sampleLastAttempts?.get(singleSelectedNode.id)?.input ?? null)
            }
            sampleOutputsByName={inVersionView ? null : sampleOutputsByName}
            sampleTrigger={inVersionView ? null : sampleTrigger}
            sampleRun={inVersionView ? null : effectiveSampleRun}
            stepTestsByNodeId={inVersionView ? undefined : stepTestsByNodeId}
            stepTest={inVersionView ? null : (stepTestsByNodeId.get(singleSelectedNode.id) ?? null)}
            stepTestSeq={inVersionView ? 0 : (testStartSeqByNodeId.get(singleSelectedNode.id) ?? 0)}
            stepTestStarting={
              inVersionView ? false : stepTestStartingNodeIds.has(singleSelectedNode.id)
            }
            stepProblemReason={
              inVersionView
                ? null
                : (settingsProblemsMap.get(singleSelectedNode.id)?.firstMessage ??
                  visibleDraftErrors.find(
                    (err) =>
                      err.nodeId === singleSelectedNode.id &&
                      (err.code === "PARAMETER_INVALID" ||
                        err.code === "EXPRESSION_INVALID" ||
                        err.code === "EXPRESSION_TYPE_ERROR"),
                  )?.message ??
                  null)
            }
            onRunStepTest={inVersionView ? undefined : runStepTest}
            latestFinishedRunId={inVersionView ? null : latestFinishedRunId}
            fetchRun={inVersionView ? undefined : handleFetchSampleRun}
            onSampleRunLoaded={inVersionView ? undefined : handleSampleRunLoaded}
            onClose={clearNodeSelection}
            onRename={handleRenameNode}
            onUpdateParameters={handleUpdateNodeParameters}
            onFormErrorChange={handleFormErrorChange}
            onFlushAutosave={flushAutosave}
            onUnauthorized={handleUnauthorized}
          />
        ) : null}
      </div>

      <StepTestPollers
        workspaceId={workspaceId}
        workflowId={workflow.id}
        activePolls={activeStepPolls}
        fetchRun={getRunAction}
        onUnauthorized={handleUnauthorized}
        onUpdate={applyStepTestPollUpdate}
      />

      <CommandPalette
        open={paletteOpen}
        actions={editorActions}
        context={actionContext}
        isMac={isMac}
        onClose={closeCommandPalette}
      />

      <ShortcutsDialog
        open={shortcutsOpen}
        actions={editorActions}
        isMac={isMac}
        onClose={closeShortcutsDialog}
      />

      <PublishDialog
        open={publishDialogOpen}
        hasWebhookTrigger={hasAnyWebhookTrigger}
        onClose={() => setPublishDialogOpen(false)}
        onPublish={handlePublishWorkflow}
        onRestoreFocus={restorePreviousFocus}
      />

      <RestoreVersionDialog
        open={restoreDialogOpen && activeVersion !== null}
        versionNumber={activeVersion?.versionNumber ?? 1}
        onClose={() => setRestoreDialogOpen(false)}
        onConfirm={handleConfirmRestore}
        onRestoreFocus={restorePreviousFocus}
      />
    </div>
  );
}
