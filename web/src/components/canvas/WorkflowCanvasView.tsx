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
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type NodeTypes,
} from "@xyflow/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { getRunAction, listRunsAction, startRunAction } from "@/app/w/run-actions";
import { graphToFlow, type FlowWorkflowNode } from "@/lib/canvas/graph-to-flow";
import { applyRunToFlow } from "@/lib/canvas/run-to-flow";
import { useRunPolling } from "@/lib/canvas/use-run-polling";
import {
  hasManualTrigger as checkHasManualTrigger,
  type RunDetailResponse,
  type RunSummaryResponse,
} from "@/lib/run-types";
import type { WorkflowResponse } from "@/lib/workflow-types";
import { CanvasTopBar } from "./CanvasTopBar";
import { RunResultsPanel } from "./RunResultsPanel";
import { WorkflowNodeCard } from "./WorkflowNodeCard";
import styles from "./WorkflowCanvas.module.css";

const NODE_TYPES: NodeTypes = {
  workflowNode: WorkflowNodeCard,
};

const AUTO_FIT_MIN_ZOOM = 0.6;
const AUTO_FIT_PADDING_PX = 64;
const MINIMAP_MIN_PANE_WIDTH = 720;

const FIT_VIEW_OPTIONS = {
  padding: `${AUTO_FIT_PADDING_PX}px`,
  duration: 0,
} as const;

interface CanvasAutoFitProps {
  containerRef: RefObject<HTMLDivElement | null>;
  userMovedRef: RefObject<boolean>;
  isEmpty: boolean;
  hasResultsPanel: boolean;
  onFirstFitDone: () => void;
}

function CanvasAutoFit({
  containerRef,
  userMovedRef,
  isEmpty,
  hasResultsPanel,
  onFirstFitDone,
}: CanvasAutoFitProps) {
  const nodesInitialized = useNodesInitialized();
  const { fitView, getNodes, getNodesBounds, setViewport } = useReactFlow<FlowWorkflowNode>();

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
            2,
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
  }, [fitIfAllowed, hasResultsPanel, isEmpty, nodesInitialized]);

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

export interface WorkflowCanvasViewProps {
  workspaceId: string;
  workspaceSlug: string;
  workflow: WorkflowResponse;
  canRun: boolean;
  initialRuns?: RunSummaryResponse[];
  initialRunId?: string | null;
  initialRunDetail?: RunDetailResponse | null;
}

export function WorkflowCanvasView({
  workspaceId,
  workspaceSlug,
  workflow,
  canRun,
  initialRuns = [],
  initialRunId = null,
  initialRunDetail = null,
}: WorkflowCanvasViewProps) {
  const router = useRouter();
  const baseFlow = useMemo(
    () => graphToFlow(workflow.graph, workflow.errors),
    [workflow.graph, workflow.errors],
  );
  const manualTriggerPresent = useMemo(
    () => checkHasManualTrigger(workflow.graph),
    [workflow.graph],
  );

  const [runs, setRuns] = useState<RunSummaryResponse[]>(initialRuns);
  const [activeRunId, setActiveRunId] = useState<string | null>(initialRunId);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [runPopoverOpen, setRunPopoverOpen] = useState(false);
  const [startingRun, setStartingRun] = useState(false);
  const [startRunError, setStartRunError] = useState<string | null>(null);
  const [showMiniMap, setShowMiniMap] = useState(false);

  const handleUnauthorized = useCallback(() => {
    router.replace("/auth/clear-session");
  }, [router]);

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
    () => applyRunToFlow(baseFlow, activeRunId ? activeRun : null, selectedNodeId),
    [activeRun, activeRunId, baseFlow, selectedNodeId],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<FlowWorkflowNode>(runFlow.nodes);

  useEffect(() => {
    setNodes((prev) => {
      const measuredById = new Map(prev.map((node) => [node.id, node.measured]));
      return runFlow.nodes.map((next) => {
        const measured = measuredById.get(next.id);
        return measured ? { ...next, measured } : next;
      });
    });
  }, [runFlow.nodes, setNodes]);

  const isEmpty = baseFlow.nodes.length === 0;
  const containerRef = useRef<HTMLDivElement>(null);
  const userMovedRef = useRef(false);
  const [readyToShow, setReadyToShow] = useState(isEmpty);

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

  const syncRunQueryParam = useCallback((nextRunId: string | null) => {
    if (typeof window === "undefined") {
      return;
    }
    const url = new URL(window.location.href);
    if (nextRunId) {
      url.searchParams.set("run", nextRunId);
    } else {
      url.searchParams.delete("run");
    }
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, []);

  const openRunView = useCallback(
    (runId: string) => {
      setActiveRunId(runId);
      setSelectedNodeId(null);
      setRunPopoverOpen(false);
      setStartRunError(null);
      syncRunQueryParam(runId);
    },
    [syncRunQueryParam],
  );

  const exitRunView = useCallback(() => {
    setActiveRunId(null);
    setSelectedNodeId(null);
    syncRunQueryParam(null);
  }, [syncRunQueryParam]);

  const handleStartRun = useCallback(
    async (payload: Record<string, unknown>) => {
      setStartingRun(true);
      setStartRunError(null);
      try {
        const result = await startRunAction(workspaceId, workflow.id, payload);
        if (result.kind === "unauthorized") {
          handleUnauthorized();
          return;
        }
        if (result.kind === "error") {
          setStartRunError(result.message);
          return;
        }
        openRunView(result.run.id);
        void refreshRunsList();
      } finally {
        setStartingRun(false);
      }
    },
    [handleUnauthorized, openRunView, refreshRunsList, workflow.id, workspaceId],
  );

  return (
    <div className={styles.canvasShell}>
      <CanvasTopBar
        workspaceSlug={workspaceSlug}
        workflowId={workflow.id}
        workflowName={workflow.name}
        revision={workflow.revision}
        errors={workflow.errors}
        canRun={canRun}
        hasManualTrigger={manualTriggerPresent}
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
        onSelectRun={openRunView}
        onOpenRunsDropdown={() => {
          void refreshRunsList();
        }}
        onExitRunView={exitRunView}
      />

      <div className={styles.canvasWorkspace}>
        <div className={styles.canvasArea}>
          <div
            ref={containerRef}
            className={`${styles.flowContainer} ${readyToShow ? styles.flowVisible : styles.flowHidden}`}
          >
            <ReactFlowProvider>
              <ReactFlow
                nodes={nodes}
                edges={runFlow.edges}
                onNodesChange={onNodesChange}
                nodeTypes={NODE_TYPES}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable={true}
                minZoom={0.2}
                onNodeClick={(_event, node) => {
                  if (activeRunId) {
                    setSelectedNodeId(node.id);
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
                  onFirstFitDone={handleFirstFitDone}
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
                {showMiniMap ? (
                  <MiniMap
                    pannable
                    zoomable
                    maskColor="rgb(11 13 18 / 0.14)"
                    nodeColor="var(--color-accent)"
                  />
                ) : null}
              </ReactFlow>
            </ReactFlowProvider>

            {isEmpty ? (
              <div className={styles.emptyOverlay}>
                <p className={styles.emptyHintTitle}>This workflow has no steps yet.</p>
                <p className={styles.emptyHintText}>
                  Step editing arrives in the next slice. Create a workflow from the lead routing
                  example to explore the canvas.
                </p>
              </div>
            ) : null}
          </div>

          {!activeRunId && workflow.errors.length > 0 ? (
            <aside className={styles.problemsPanel} aria-label="Workflow problems">
              <h2 className={styles.problemsHeading}>Problems ({workflow.errors.length})</h2>
              <ul className={styles.problemsList}>
                {workflow.errors.map((err, idx) => (
                  <li
                    key={`${err.code}-${err.nodeId ?? "graph"}-${idx}`}
                    className={styles.problemItem}
                  >
                    <span className={styles.problemDot} aria-hidden="true" />
                    <span>{err.message}</span>
                  </li>
                ))}
              </ul>
            </aside>
          ) : null}
        </div>

        {activeRunId ? (
          <RunResultsPanel
            run={activeRun}
            loading={runLoading}
            pollError={pollError}
            timedOut={pollTimedOut}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
          />
        ) : null}
      </div>
    </div>
  );
}
