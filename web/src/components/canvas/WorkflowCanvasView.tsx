"use client";

import "@xyflow/react/dist/style.css";

import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useNodesInitialized,
  useNodesState,
  useReactFlow,
  type FitViewOptions,
  type NodeTypes,
} from "@xyflow/react";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { graphToFlow, type FlowWorkflowNode } from "@/lib/canvas/graph-to-flow";
import type { WorkflowResponse } from "@/lib/workflow-types";
import { CanvasTopBar } from "./CanvasTopBar";
import { WorkflowNodeCard } from "./WorkflowNodeCard";
import styles from "./WorkflowCanvas.module.css";

const NODE_TYPES: NodeTypes = {
  workflowNode: WorkflowNodeCard,
};

const FIT_VIEW_OPTIONS: FitViewOptions = {
  padding: "64px",
  duration: 0,
};

interface CanvasAutoFitProps {
  containerRef: RefObject<HTMLDivElement | null>;
  userMovedRef: RefObject<boolean>;
  isEmpty: boolean;
  onFirstFitDone: () => void;
}

function CanvasAutoFit({
  containerRef,
  userMovedRef,
  isEmpty,
  onFirstFitDone,
}: CanvasAutoFitProps) {
  const nodesInitialized = useNodesInitialized();
  const { fitView } = useReactFlow();

  const fitIfAllowed = useCallback(
    (markDone: boolean) => {
      if (userMovedRef.current) {
        if (markDone) {
          onFirstFitDone();
        }
        return;
      }
      void fitView(FIT_VIEW_OPTIONS).finally(() => {
        if (markDone) {
          onFirstFitDone();
        }
      });
    },
    [fitView, onFirstFitDone, userMovedRef],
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
  workspaceSlug: string;
  workflow: WorkflowResponse;
}

export function WorkflowCanvasView({ workspaceSlug, workflow }: WorkflowCanvasViewProps) {
  const mapped = useMemo(
    () => graphToFlow(workflow.graph, workflow.errors),
    [workflow.graph, workflow.errors],
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<FlowWorkflowNode>(mapped.nodes);

  useEffect(() => {
    setNodes(mapped.nodes);
  }, [mapped.nodes, setNodes]);

  const isEmpty = mapped.nodes.length === 0;
  const containerRef = useRef<HTMLDivElement>(null);
  const userMovedRef = useRef(false);
  const [readyToShow, setReadyToShow] = useState(isEmpty);

  const handleFirstFitDone = useCallback(() => {
    setReadyToShow(true);
  }, []);

  const markUserMoved = useCallback(() => {
    userMovedRef.current = true;
  }, []);

  return (
    <div className={styles.canvasShell}>
      <CanvasTopBar
        workspaceSlug={workspaceSlug}
        workflowName={workflow.name}
        revision={workflow.revision}
        errors={workflow.errors}
      />

      <div className={styles.canvasArea}>
        <div
          ref={containerRef}
          className={`${styles.flowContainer} ${readyToShow ? styles.flowVisible : styles.flowHidden}`}
        >
          <ReactFlowProvider>
            <ReactFlow
              nodes={nodes}
              edges={mapped.edges}
              onNodesChange={onNodesChange}
              nodeTypes={NODE_TYPES}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={true}
              minZoom={0.2}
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
              <MiniMap
                pannable
                zoomable
                maskColor="rgb(11 13 18 / 0.14)"
                nodeColor="var(--color-accent)"
              />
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

        {workflow.errors.length > 0 ? (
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
    </div>
  );
}
