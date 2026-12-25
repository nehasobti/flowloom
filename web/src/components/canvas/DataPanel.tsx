"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { GetRunActionResult } from "@/app/w/run-actions";
import { Button } from "@/components/Button";
import {
  DATA_FIELD_DRAG_MIME,
  buildFieldLevel,
  buildTableRows,
  getEarlierStepsWithOutput,
  getLastAttemptByNodeId,
  type DataFieldPayload,
  type DataFieldRow,
  type DataFieldSource,
} from "@/lib/canvas/data-fields";
import { NODE_TYPE_META } from "@/lib/canvas/graph-to-flow";
import type { StepTestRecord } from "@/lib/canvas/step-test";
import { formatRunRelativeTime, type RunDetailResponse } from "@/lib/run-types";
import { useRelativeTimeTick } from "@/lib/use-relative-time-tick";
import type { WorkflowGraph, WorkflowNode } from "@/lib/workflow-types";
import { JsonTree } from "./JsonTree";
import styles from "./WorkflowCanvas.module.css";

const DATA_PANEL_OPEN_STORAGE_KEY = "flowloom.dataPanel.open";
const THIS_STEP_INPUT_SOURCE = "__input__";

type DataTab = "input" | "output";
type DataView = "fields" | "table" | "json";

function readStoredOpen(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    return window.localStorage.getItem(DATA_PANEL_OPEN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function writeStoredOpen(open: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(DATA_PANEL_OPEN_STORAGE_KEY, open ? "1" : "0");
  } catch {
    // Ignore blocked storage.
  }
}

export interface DataPanelProps {
  node: WorkflowNode;
  graph?: WorkflowGraph;
  editable: boolean;
  versionReadOnly?: boolean;
  sampleRun: RunDetailResponse | null;
  stepTest?: StepTestRecord | null;
  stepTestSeq?: number;
  latestFinishedRunId?: string | null;
  fetchRun?: (runId: string) => Promise<GetRunActionResult>;
  onSampleRunLoaded?: (run: RunDetailResponse) => void;
  onUnauthorized?: () => void;
  onInsertField?: (payload: DataFieldPayload) => string | null;
  externalNotice?: string | null;
  onClearExternalNotice?: () => void;
}

interface FieldTreeLevelProps {
  container: unknown;
  source: DataFieldSource;
  stepName?: string;
  parentSegments: DataFieldRow["segments"];
  depth: number;
  canInsert: boolean;
  expandedIds: ReadonlySet<string>;
  onToggleExpand: (id: string) => void;
  onInsert: (payload: DataFieldPayload) => void;
}

function FieldTreeLevel({
  container,
  source,
  stepName,
  parentSegments,
  depth,
  canInsert,
  expandedIds,
  onToggleExpand,
  onInsert,
}: FieldTreeLevelProps) {
  const level = useMemo(
    () => buildFieldLevel(container, source, parentSegments, stepName),
    [container, parentSegments, source, stepName],
  );

  if (depth === 0 && level.rows.length === 0) {
    return <p className={styles.dataEmptyText}>No fields</p>;
  }

  return (
    <ul
      className={depth === 0 ? styles.dataFieldList : styles.dataFieldNestedList}
      role={depth === 0 ? "list" : "group"}
    >
      {level.rows.map((row) => {
        const isExpanded = row.expandable && expandedIds.has(row.id);
        return (
          <li key={row.id} className={styles.dataFieldItem}>
            <div className={styles.dataFieldRow}>
              {row.expandable ? (
                <button
                  type="button"
                  className={styles.dataExpandButton}
                  aria-expanded={isExpanded}
                  aria-label={
                    isExpanded ? `Collapse ${row.displayName}` : `Expand ${row.displayName}`
                  }
                  onClick={() => onToggleExpand(row.id)}
                >
                  <span aria-hidden="true">{isExpanded ? "▾" : "▸"}</span>
                </button>
              ) : (
                <span className={styles.dataExpandSpacer} aria-hidden="true" />
              )}

              {canInsert ? (
                <button
                  type="button"
                  className={styles.dataFieldInsertButton}
                  aria-label={`Insert ${row.expressionPath}`}
                  disabled={!row.insertable}
                  draggable={row.insertable}
                  onDragStart={(event) => {
                    if (!row.insertable) {
                      event.preventDefault();
                      return;
                    }
                    event.dataTransfer.setData(DATA_FIELD_DRAG_MIME, JSON.stringify(row.payload));
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  onClick={() => {
                    if (row.insertable) {
                      onInsert(row.payload);
                    }
                  }}
                >
                  <span className={styles.dataFieldName}>{row.displayName}</span>
                  <span className={styles.dataFieldType}>{row.typeLabel}</span>
                </button>
              ) : (
                <div className={styles.dataFieldStaticRow}>
                  <span className={styles.dataFieldName}>{row.displayName}</span>
                  <span className={styles.dataFieldType}>{row.typeLabel}</span>
                </div>
              )}
            </div>

            {isExpanded ? (
              <FieldTreeLevel
                container={row.value}
                source={source}
                stepName={stepName}
                parentSegments={row.segments}
                depth={depth + 1}
                canInsert={canInsert}
                expandedIds={expandedIds}
                onToggleExpand={onToggleExpand}
                onInsert={onInsert}
              />
            ) : null}
          </li>
        );
      })}
      {level.hiddenCount > 0 ? (
        <li className={styles.dataMoreRow}>and {level.hiddenCount} more</li>
      ) : null}
    </ul>
  );
}

export function DataPanel({
  node,
  graph,
  editable,
  versionReadOnly = false,
  sampleRun,
  stepTest = null,
  stepTestSeq = 0,
  latestFinishedRunId = null,
  fetchRun,
  onSampleRunLoaded,
  onUnauthorized,
  onInsertField,
  externalNotice = null,
  onClearExternalNotice,
}: DataPanelProps) {
  const meta = NODE_TYPE_META[node.type];
  const isTrigger = meta.isTrigger;
  const hasMultipleOutputs = meta.outputs.length > 1;
  const sourceSelectId = useId();
  const bodyId = useId();
  const tickNowMs = useRelativeTimeTick();

  const [open, setOpen] = useState<boolean>(() => readStoredOpen() || Boolean(stepTest));
  const [tab, setTab] = useState<DataTab>(() =>
    isTrigger || (Boolean(stepTest) && !sampleRun) ? "output" : "input",
  );
  const [view, setView] = useState<DataView>("fields");
  const [outputSource, setOutputSource] = useState<"test" | "run">(() =>
    stepTest ? "test" : "run",
  );
  const [selectedSource, setSelectedSource] = useState<string>(THIS_STEP_INPUT_SOURCE);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [loadingRun, setLoadingRun] = useState(false);
  const [loadRunError, setLoadRunError] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<string | null>(null);

  const loadSeqRef = useRef(0);
  const prevSampleRunIdRef = useRef<string | null>(sampleRun?.id ?? null);
  const prevStepTestSeqRef = useRef<number>(stepTestSeq);

  useEffect(() => {
    if (stepTestSeq > prevStepTestSeqRef.current) {
      prevStepTestSeqRef.current = stepTestSeq;
      setOpen(true);
      setTab("output");
      setOutputSource("test");
      setLocalNotice(null);
    }
  }, [stepTestSeq]);

  // If another run becomes the sample run while a load is in flight, invalidate the in-flight load.
  useEffect(() => {
    const currentId = sampleRun?.id ?? null;
    if (currentId !== prevSampleRunIdRef.current) {
      prevSampleRunIdRef.current = currentId;
      loadSeqRef.current += 1;
      setLoadingRun(false);
      setLoadRunError(null);
    }
  }, [sampleRun?.id]);

  // Cancel any in-flight load on unmount.
  useEffect(() => {
    return () => {
      loadSeqRef.current += 1;
    };
  }, []);

  const lastAttempts = useMemo(
    () => (sampleRun ? getLastAttemptByNodeId(sampleRun) : null),
    [sampleRun],
  );
  const stepExec = lastAttempts?.get(node.id) ?? null;

  const earlierSteps = useMemo(() => {
    if (!sampleRun || !graph || isTrigger) {
      return [];
    }
    return getEarlierStepsWithOutput(graph, node.id, sampleRun);
  }, [graph, isTrigger, node.id, sampleRun]);

  const effectiveSource = useMemo(() => {
    if (selectedSource === THIS_STEP_INPUT_SOURCE) {
      return THIS_STEP_INPUT_SOURCE;
    }
    return earlierSteps.some((step) => step.nodeId === selectedSource)
      ? selectedSource
      : THIS_STEP_INPUT_SOURCE;
  }, [earlierSteps, selectedSource]);

  const selectedEarlierStep = useMemo(
    () => earlierSteps.find((step) => step.nodeId === effectiveSource) ?? null,
    [earlierSteps, effectiveSource],
  );

  const handleToggleOpen = () => {
    setOpen((prev) => {
      const next = !prev;
      writeStoredOpen(next);
      return next;
    });
  };

  const handleLoadLastRun = async () => {
    if (!latestFinishedRunId || !fetchRun || loadingRun) {
      return;
    }
    const seq = ++loadSeqRef.current;
    setLoadingRun(true);
    setLoadRunError(null);
    try {
      const result = await fetchRun(latestFinishedRunId);
      if (seq !== loadSeqRef.current) {
        return;
      }
      if (result.kind === "unauthorized") {
        onUnauthorized?.();
        return;
      }
      if (result.kind !== "ok") {
        setLoadRunError("Could not load the run");
        return;
      }
      onSampleRunLoaded?.(result.run);
    } catch {
      if (seq === loadSeqRef.current) {
        setLoadRunError("Could not load the run");
      }
    } finally {
      if (seq === loadSeqRef.current) {
        setLoadingRun(false);
      }
    }
  };

  const handleToggleExpand = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleInsert = (payload: DataFieldPayload) => {
    onClearExternalNotice?.();
    if (!editable || !onInsertField) {
      return;
    }
    const notice = onInsertField(payload);
    setLocalNotice(notice);
  };

  const activeNotice = externalNotice ?? localNotice;

  const hasRunOutput = Boolean(sampleRun && stepExec);
  const hasTestResult = Boolean(stepTest);
  const showingTestOnOutput =
    tab === "output" && hasTestResult && (outputSource === "test" || !hasRunOutput);

  const activeSourceKind: DataFieldSource =
    tab === "input" && effectiveSource !== THIS_STEP_INPUT_SOURCE ? "node" : "input";
  const activeStepName =
    tab === "input" && selectedEarlierStep ? selectedEarlierStep.name : undefined;
  const activeData =
    tab === "output"
      ? showingTestOnOutput
        ? (stepTest?.execution?.output ?? null)
        : (stepExec?.output ?? null)
      : effectiveSource === THIS_STEP_INPUT_SOURCE
        ? (stepExec?.input ?? null)
        : (selectedEarlierStep?.output ?? null);

  const canInsert = editable && tab === "input" && !isTrigger;

  const tableData = useMemo(
    () => (view === "table" ? buildTableRows(activeData, activeSourceKind, activeStepName) : null),
    [activeData, activeSourceKind, activeStepName, view],
  );

  const runRelativeTime = sampleRun
    ? formatRunRelativeTime(
        sampleRun.finishedAt ?? sampleRun.createdAt,
        tickNowMs > 0 ? new Date(tickNowMs) : undefined,
      )
    : null;

  const testRelativeTime =
    stepTest && (stepTest.status === "succeeded" || stepTest.status === "failed")
      ? formatRunRelativeTime(
          stepTest.finishedAt ?? stepTest.startedAt ?? new Date().toISOString(),
          tickNowMs > 0 ? new Date(tickNowMs) : undefined,
        )
      : null;

  const headerMetaText = showingTestOnOutput
    ? testRelativeTime
      ? `From a test ${testRelativeTime}`
      : null
    : runRelativeTime
      ? `From a run ${runRelativeTime}`
      : null;

  const hasAnyDataSource = Boolean(sampleRun || stepTest);

  const outputBranchPort =
    tab === "output" && hasMultipleOutputs
      ? showingTestOnOutput
        ? (stepTest?.execution?.outputPort ?? null)
        : (stepExec?.outputPort ?? null)
      : null;

  return (
    <section
      className={open ? `${styles.dataPanel} ${styles.dataPanelOpen}` : styles.dataPanel}
      aria-label="Data"
    >
      <button
        type="button"
        className={styles.dataPanelToggle}
        aria-expanded={open}
        aria-controls={bodyId}
        onClick={handleToggleOpen}
      >
        <span className={styles.dataPanelToggleLeft}>
          <span aria-hidden="true">{open ? "▾" : "▸"}</span>
          <span>Data</span>
        </span>
        {!versionReadOnly && headerMetaText ? (
          <span className={styles.dataPanelMeta}>{headerMetaText}</span>
        ) : null}
      </button>

      {open ? (
        <div id={bodyId} className={styles.dataPanelBody}>
          {versionReadOnly ? (
            <div className={styles.dataEmptyState}>
              <p className={styles.dataEmptyText}>
                Step data is not shown when viewing a saved version.
              </p>
            </div>
          ) : !hasAnyDataSource ? (
            <div className={styles.dataEmptyState}>
              {loadRunError ? (
                <>
                  <p className={styles.settingsFieldError} role="alert">
                    {loadRunError}
                  </p>
                  {latestFinishedRunId && fetchRun ? (
                    <Button
                      type="button"
                      variant="secondary"
                      loading={loadingRun}
                      onClick={() => void handleLoadLastRun()}
                    >
                      Retry
                    </Button>
                  ) : null}
                </>
              ) : latestFinishedRunId && fetchRun ? (
                <Button
                  type="button"
                  variant="secondary"
                  loading={loadingRun}
                  onClick={() => void handleLoadLastRun()}
                >
                  Load last run
                </Button>
              ) : (
                <p className={styles.dataEmptyText}>Run the workflow to see data here</p>
              )}
            </div>
          ) : !stepExec && !hasTestResult ? (
            <div className={styles.dataEmptyState}>
              <p className={styles.dataEmptyText}>This step did not run in that run</p>
            </div>
          ) : (
            <>
              <div className={styles.dataControlsRow}>
                <div className={styles.dataTabList} role="tablist" aria-label="Data tab">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "input"}
                    className={
                      tab === "input"
                        ? `${styles.dataTabButton} ${styles.dataTabButtonActive}`
                        : styles.dataTabButton
                    }
                    onClick={() => {
                      setTab("input");
                      setLocalNotice(null);
                      onClearExternalNotice?.();
                    }}
                  >
                    Input
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={tab === "output"}
                    className={
                      tab === "output"
                        ? `${styles.dataTabButton} ${styles.dataTabButtonActive}`
                        : styles.dataTabButton
                    }
                    onClick={() => {
                      setTab("output");
                      setLocalNotice(null);
                      onClearExternalNotice?.();
                    }}
                  >
                    Output
                  </button>
                </div>

                <div className={styles.dataViewGroup} role="group" aria-label="Data view">
                  {(["fields", "table", "json"] as const).map((v) => {
                    const label = v === "fields" ? "Fields" : v === "table" ? "Table" : "JSON";
                    return (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={view === v}
                        className={
                          view === v
                            ? `${styles.dataViewButton} ${styles.dataViewButtonActive}`
                            : styles.dataViewButton
                        }
                        onClick={() => setView(v)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {tab === "output" && hasTestResult && hasRunOutput ? (
                <div className={styles.dataTestSwitchRow}>
                  {showingTestOnOutput ? (
                    <button
                      type="button"
                      className={styles.dataTestSwitchButton}
                      onClick={() => setOutputSource("run")}
                    >
                      Show run data
                    </button>
                  ) : (
                    <button
                      type="button"
                      className={styles.dataTestSwitchButton}
                      onClick={() => setOutputSource("test")}
                    >
                      Show test result
                    </button>
                  )}
                </div>
              ) : null}

              {tab === "input" && !isTrigger && sampleRun && stepExec ? (
                <div className={styles.dataSourceRow}>
                  <label htmlFor={sourceSelectId} className={styles.dataSourceLabel}>
                    From
                  </label>
                  <select
                    id={sourceSelectId}
                    className={styles.dataSourceSelect}
                    value={effectiveSource}
                    onChange={(event) => {
                      setSelectedSource(event.target.value);
                      setLocalNotice(null);
                      onClearExternalNotice?.();
                    }}
                  >
                    <option value={THIS_STEP_INPUT_SOURCE}>This step&apos;s input</option>
                    {earlierSteps.map((step) => (
                      <option key={step.nodeId} value={step.nodeId}>
                        {step.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {activeNotice ? (
                <p className={styles.dataNotice} role="status" aria-live="polite">
                  {activeNotice}
                </p>
              ) : null}

              <div className={styles.dataContent}>
                {tab === "input" && isTrigger ? (
                  <p className={styles.dataEmptyText}>This step has no input</p>
                ) : tab === "input" && !sampleRun ? (
                  <div className={styles.dataEmptyState}>
                    {latestFinishedRunId && fetchRun ? (
                      <Button
                        type="button"
                        variant="secondary"
                        loading={loadingRun}
                        onClick={() => void handleLoadLastRun()}
                      >
                        Load last run
                      </Button>
                    ) : (
                      <p className={styles.dataEmptyText}>Run the workflow to see data here</p>
                    )}
                  </div>
                ) : tab === "input" && !stepExec ? (
                  <p className={styles.dataEmptyText}>This step did not run in that run</p>
                ) : showingTestOnOutput && stepTest && stepTest.timedOut ? (
                  <p className={styles.settingsFieldError} role="alert">
                    This test is taking too long. Try again.
                  </p>
                ) : showingTestOnOutput && stepTest && stepTest.errorMessage ? (
                  <p className={styles.settingsFieldError} role="alert">
                    {stepTest.errorMessage}
                  </p>
                ) : showingTestOnOutput && stepTest && stepTest.status === "queued" ? (
                  <p className={styles.dataEmptyText} role="status" aria-live="polite">
                    Waiting to start…
                  </p>
                ) : showingTestOnOutput && stepTest && stepTest.status === "running" ? (
                  <p className={styles.dataEmptyText} role="status" aria-live="polite">
                    Running…
                  </p>
                ) : showingTestOnOutput && stepTest && stepTest.status === "failed" ? (
                  <p className={styles.settingsFieldError} role="alert">
                    {stepTest.execution?.error?.message ?? "Step test failed."}
                  </p>
                ) : !showingTestOnOutput &&
                  tab === "output" &&
                  stepExec &&
                  stepExec.status === "failed" &&
                  stepExec.error ? (
                  <p className={styles.settingsFieldError} role="alert">
                    {stepExec.error.message}
                  </p>
                ) : (
                  <>
                    {outputBranchPort ? (
                      <p className={styles.branchOutcome}>Took the {outputBranchPort} branch</p>
                    ) : null}
                    {view === "fields" ? (
                      <FieldTreeLevel
                        container={activeData}
                        source={activeSourceKind}
                        stepName={activeStepName}
                        parentSegments={[]}
                        depth={0}
                        canInsert={canInsert}
                        expandedIds={expandedIds}
                        onToggleExpand={handleToggleExpand}
                        onInsert={handleInsert}
                      />
                    ) : view === "table" ? (
                      !tableData || tableData.rows.length === 0 ? (
                        <p className={styles.dataEmptyText}>No fields</p>
                      ) : (
                        <>
                          <table className={styles.dataTable}>
                            <thead>
                              <tr>
                                <th scope="col">Field</th>
                                <th scope="col">Value</th>
                              </tr>
                            </thead>
                            <tbody>
                              {tableData.rows.map((row) => (
                                <tr
                                  key={row.key}
                                  draggable={canInsert && row.insertable}
                                  onDragStart={(event) => {
                                    if (!canInsert || !row.insertable) {
                                      event.preventDefault();
                                      return;
                                    }
                                    event.dataTransfer.setData(
                                      DATA_FIELD_DRAG_MIME,
                                      JSON.stringify(row.payload),
                                    );
                                    event.dataTransfer.effectAllowed = "copy";
                                  }}
                                >
                                  <td>
                                    {canInsert ? (
                                      <button
                                        type="button"
                                        className={styles.dataTableInsertButton}
                                        aria-label={`Insert ${row.expressionPath}`}
                                        disabled={!row.insertable}
                                        onClick={() => {
                                          if (row.insertable) {
                                            handleInsert(row.payload);
                                          }
                                        }}
                                      >
                                        {row.key}
                                      </button>
                                    ) : (
                                      <span className={styles.dataFieldName}>{row.key}</span>
                                    )}
                                  </td>
                                  <td className={styles.dataTableValueCell}>
                                    {row.formattedValue}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                          {tableData.hiddenCount > 0 ? (
                            <p className={styles.dataMoreRow}>and {tableData.hiddenCount} more</p>
                          ) : null}
                        </>
                      )
                    ) : activeData === null || activeData === undefined ? (
                      <p className={styles.dataEmptyText}>No fields</p>
                    ) : (
                      <JsonTree value={activeData} />
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
