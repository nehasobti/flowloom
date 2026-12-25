"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { GetRunActionResult } from "@/app/w/run-actions";
import {
  createWebhookAction,
  listWebhooksAction,
  type CreateWebhookActionResult,
  type ListWebhooksActionResult,
} from "@/app/w/workflow-actions";
import { Button } from "@/components/Button";
import type { DataFieldPayload } from "@/lib/canvas/data-fields";
import type { SuggestionSources } from "@/lib/canvas/expression-suggest";
import { NODE_TYPE_META } from "@/lib/canvas/graph-to-flow";
import { schemaAllowsExpressions, type ParameterSchema } from "@/lib/canvas/parameter-schema";
import { validateNodeName } from "@/lib/canvas/step-settings";
import {
  resolveDefaultStepTestInput,
  resolveInitialStepTestInput,
  writeStoredStepTestInput,
  type StepTestRecord,
} from "@/lib/canvas/step-test";
import type { StartStepTestOutcome } from "@/lib/canvas/use-step-tests";
import type { ValidateExpressionsFn } from "@/lib/canvas/use-expression-check";
import {
  useExpressionFields,
  type LoadExpressionFieldsFn,
} from "@/lib/canvas/use-expression-fields";
import type { PreviewExpressionsFn } from "@/lib/canvas/use-expression-preview";
import { formatRunRelativeTime, type RunDetailResponse } from "@/lib/run-types";
import { useRelativeTimeTick } from "@/lib/use-relative-time-tick";
import type {
  ExpressionFunctionInfo,
  PublishedWorkflowInfo,
  WorkflowGraph,
  WorkflowNode,
} from "@/lib/workflow-types";
import { DataPanel } from "./DataPanel";
import { SchemaForm } from "./SchemaForm";
import { JsonInputPopover } from "./TestDataPopover";
import styles from "./WorkflowCanvas.module.css";

export interface StepSettingsPanelProps {
  node: WorkflowNode;
  allNodes: readonly WorkflowNode[];
  editable: boolean;
  versionReadOnly?: boolean;
  parameterSchema?: ParameterSchema | null;
  loadingNodeTypes?: boolean;
  onRetryLoadNodeTypes?: () => void;
  serverParameterErrors?: readonly string[];
  workspaceSlug?: string;
  workflowId?: string;
  graph?: WorkflowGraph;
  publishedInfo?: PublishedWorkflowInfo | null;
  onClose: () => void;
  onRename: (nodeId: string, name: string) => void;
  onUpdateParameters: (
    nodeId: string,
    parameters: Record<string, unknown>,
    options?: { merge?: boolean },
  ) => void;
  onFormErrorChange?: (nodeId: string, firstError: string | null) => void;
  onFlushAutosave?: () => Promise<boolean>;
  onUnauthorized?: () => void;
  loadWebhooks?: (workspaceSlug: string, workflowId: string) => Promise<ListWebhooksActionResult>;
  createWebhook?: (
    workspaceSlug: string,
    workflowId: string,
    nodeId: string,
  ) => Promise<CreateWebhookActionResult>;
  validateExpressions?: ValidateExpressionsFn;
  previewExpressions?: PreviewExpressionsFn;
  loadExpressionFields?: LoadExpressionFieldsFn;
  expressionFunctions?: readonly ExpressionFunctionInfo[];
  sampleRunId?: string | null;
  hasSampleRunForNode?: boolean;
  sampleInput?: Record<string, unknown> | null;
  sampleOutputsByName?: ReadonlyMap<string, Record<string, unknown>> | null;
  sampleTrigger?: Record<string, unknown> | null;
  sampleRun?: RunDetailResponse | null;
  stepTestsByNodeId?: ReadonlyMap<string, StepTestRecord>;
  stepTest?: StepTestRecord | null;
  stepTestSeq?: number;
  stepTestStarting?: boolean;
  stepProblemReason?: string | null;
  onRunStepTest?: (
    nodeId: string,
    input: Record<string, unknown>,
    sourceRunId: string | null,
  ) => Promise<StartStepTestOutcome>;
  latestFinishedRunId?: string | null;
  fetchRun?: (runId: string) => Promise<GetRunActionResult>;
  onSampleRunLoaded?: (run: RunDetailResponse) => void;
  formResetKey?: number;
  focusRequestSeq?: number;
  onFocusRequestHandled?: (seq: number) => void;
}

function mapWebhookErrorMessage(kind: string): string {
  switch (kind) {
    case "forbidden":
      return "You don't have permission to manage web addresses.";
    case "invalid":
      return "Save your changes first, then try again.";
    case "not_found":
      return "This workflow could not be found.";
    default:
      return "Flowloom is unavailable. Try again in a moment.";
  }
}

function WebhookSettingsFields({
  node,
  editable,
  workspaceSlug,
  workflowId,
  publishedInfo = null,
  onFlushAutosave,
  onUnauthorized,
  loadWebhooks = listWebhooksAction,
  createWebhook = createWebhookAction,
}: {
  node: WorkflowNode;
  editable: boolean;
  workspaceSlug?: string;
  workflowId?: string;
  publishedInfo?: PublishedWorkflowInfo | null;
  onFlushAutosave?: () => Promise<boolean>;
  onUnauthorized?: () => void;
  loadWebhooks?: (workspaceSlug: string, workflowId: string) => Promise<ListWebhooksActionResult>;
  createWebhook?: (
    workspaceSlug: string,
    workflowId: string,
    nodeId: string,
  ) => Promise<CreateWebhookActionResult>;
}) {
  const urlInputId = useId();
  const tickNowMs = useRelativeTimeTick();
  const [loading, setLoading] = useState<boolean>(Boolean(workspaceSlug && workflowId));
  const [existingCreatedAt, setExistingCreatedAt] = useState<string | null>(null);
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [confirmRotate, setConfirmRotate] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const loadWebhooksRef = useRef(loadWebhooks);
  const onUnauthorizedRef = useRef(onUnauthorized);
  useEffect(() => {
    loadWebhooksRef.current = loadWebhooks;
    onUnauthorizedRef.current = onUnauthorized;
  }, [loadWebhooks, onUnauthorized]);

  useEffect(() => {
    if (!workspaceSlug || !workflowId) {
      return;
    }
    let cancelled = false;
    void loadWebhooksRef
      .current(workspaceSlug, workflowId)
      .then((res) => {
        if (cancelled) {
          return;
        }
        setLoading(false);
        if (!res.ok) {
          if (res.kind === "unauthorized") {
            onUnauthorizedRef.current?.();
            return;
          }
          setErrorMessage(mapWebhookErrorMessage(res.kind));
          return;
        }
        const match = res.endpoints.find((ep) => ep.nodeId === node.id);
        setExistingCreatedAt(match?.createdAt ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          setLoading(false);
          setErrorMessage("Flowloom is unavailable. Try again in a moment.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [node.id, workflowId, workspaceSlug]);

  const handleCreateOrRotate = async () => {
    if (!editable || !workspaceSlug || !workflowId || busy) {
      return;
    }
    setBusy(true);
    setErrorMessage(null);
    setCopied(false);
    try {
      if (onFlushAutosave) {
        const flushed = await onFlushAutosave();
        if (!flushed) {
          setErrorMessage("Save your changes first, then try again.");
          return;
        }
      }
      const res = await createWebhook(workspaceSlug, workflowId, node.id);
      if (!res.ok) {
        if (res.kind === "unauthorized") {
          onUnauthorized?.();
          return;
        }
        setErrorMessage(mapWebhookErrorMessage(res.kind));
        return;
      }
      setCreatedUrl(res.url);
      setExistingCreatedAt(new Date().toISOString());
      setConfirmRotate(false);
    } catch {
      setErrorMessage("Flowloom is unavailable. Try again in a moment.");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!createdUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(createdUrl);
      setCopied(true);
    } catch {
      setErrorMessage("Could not copy automatically. Select the address and copy it.");
    }
  };

  const relativeCreated = existingCreatedAt
    ? formatRunRelativeTime(existingCreatedAt, tickNowMs > 0 ? new Date(tickNowMs) : undefined)
    : null;

  const needsPublish =
    !publishedInfo ||
    (publishedInfo.webhookNodeIds !== undefined && !publishedInfo.webhookNodeIds.includes(node.id));

  return (
    <div className={styles.settingsFields}>
      {needsPublish ? (
        <p className={styles.webhookPublishHint}>Publish the workflow to make this address work.</p>
      ) : null}
      {loading ? (
        <p className={styles.settingsInfoText}>Loading web address…</p>
      ) : createdUrl ? (
        <div className={styles.settingsFieldGroup}>
          <label htmlFor={urlInputId} className={styles.settingsLabel}>
            Web address
          </label>
          <div className={styles.webhookUrlRow}>
            <input
              id={urlInputId}
              type="text"
              readOnly
              className={styles.settingsInput}
              value={createdUrl}
              onFocus={(event) => event.currentTarget.select()}
            />
            <Button type="button" variant="secondary" onClick={() => void handleCopy()}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className={styles.webhookWarning}>Copy it now. For safety it is shown only once.</p>
        </div>
      ) : existingCreatedAt ? (
        <div className={styles.settingsFieldGroup}>
          <p className={styles.settingsInfoText}>
            Web address created {relativeCreated}. It is hidden for safety.
          </p>
          {editable ? (
            confirmRotate ? (
              <div
                className={styles.webhookConfirmBox}
                role="region"
                aria-label="Confirm replacement"
              >
                <p className={styles.webhookConfirmText}>
                  The old address will stop working. Continue?
                </p>
                <div className={styles.webhookConfirmActions}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setConfirmRotate(false)}
                    disabled={busy}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    variant="danger"
                    onClick={() => void handleCreateOrRotate()}
                    loading={busy}
                  >
                    Continue
                  </Button>
                </div>
              </div>
            ) : (
              <div>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    setErrorMessage(null);
                    setConfirmRotate(true);
                  }}
                >
                  Get a new address
                </Button>
              </div>
            )
          ) : null}
        </div>
      ) : (
        <div className={styles.settingsFieldGroup}>
          <p className={styles.settingsInfoText}>
            {editable
              ? "Other apps can start this workflow by sending data to its web address."
              : "No web address has been created yet."}
          </p>
          {editable ? (
            <div>
              <Button
                type="button"
                variant="primary"
                onClick={() => void handleCreateOrRotate()}
                loading={busy}
              >
                Create web address
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {errorMessage ? (
        <p className={styles.settingsFieldError} role="alert">
          {errorMessage}
        </p>
      ) : null}

      <p className={styles.settingsHint}>
        Send a POST with a JSON object. Later steps read it as body, e.g. body.email. Query values
        are in query, and content-type / user-agent in headers.
      </p>
    </div>
  );
}

interface StepSettingsFormProps extends StepSettingsPanelProps {
  closeButtonRef: React.RefObject<HTMLButtonElement | null>;
  onRegisterInsertHandler: (handler: ((payload: DataFieldPayload) => string | null) | null) => void;
  onDataInsertNotice: (message: string | null) => void;
}

function StepSettingsForm({
  node,
  allNodes,
  editable,
  versionReadOnly = false,
  parameterSchema = null,
  loadingNodeTypes = false,
  onRetryLoadNodeTypes,
  serverParameterErrors = [],
  workspaceSlug,
  workflowId,
  graph,
  publishedInfo = null,
  onRename,
  onUpdateParameters,
  onFormErrorChange,
  onFlushAutosave,
  onUnauthorized,
  loadWebhooks,
  createWebhook,
  validateExpressions,
  previewExpressions,
  loadExpressionFields,
  expressionFunctions = [],
  sampleRunId = null,
  hasSampleRunForNode,
  sampleInput = null,
  sampleOutputsByName = null,
  sampleTrigger = null,
  focusRequestSeq = 0,
  onFocusRequestHandled,
  closeButtonRef,
  onRegisterInsertHandler,
  onDataInsertNotice,
}: StepSettingsFormProps) {
  const nameId = useId();
  const nameInputRef = useRef<HTMLInputElement>(null);
  const lastHandledFocusSeqRef = useRef(0);
  const [nameInput, setNameInput] = useState<string>(node.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [childError, setChildError] = useState<string | null>(null);

  useEffect(() => {
    if (focusRequestSeq <= 0 || focusRequestSeq === lastHandledFocusSeqRef.current) {
      return;
    }
    lastHandledFocusSeqRef.current = focusRequestSeq;
    if (editable && nameInputRef.current && !nameInputRef.current.disabled) {
      nameInputRef.current.focus();
    } else {
      closeButtonRef.current?.focus();
    }
    onFocusRequestHandled?.(focusRequestSeq);
  }, [closeButtonRef, editable, focusRequestSeq, onFocusRequestHandled]);

  const staticFields = useExpressionFields({
    workspaceSlug,
    workflowId,
    graph,
    nodeId: node.id,
    loadFields: loadExpressionFields,
  });

  const otherStepNames = useMemo(
    () => allNodes.filter((n) => n.id !== node.id).map((n) => n.name),
    [allNodes, node.id],
  );
  const suggestionSources = useMemo<SuggestionSources>(
    () => ({
      functions: expressionFunctions,
      stepNames: otherStepNames,
      sampleInput,
      sampleOutputsByName,
      sampleTrigger,
      staticFields,
    }),
    [
      expressionFunctions,
      otherStepNames,
      sampleInput,
      sampleOutputsByName,
      sampleTrigger,
      staticFields,
    ],
  );

  const combinedFormError = nameError ?? childError;
  const onFormErrorChangeRef = useRef(onFormErrorChange);
  useEffect(() => {
    onFormErrorChangeRef.current = onFormErrorChange;
  }, [onFormErrorChange]);

  useEffect(() => {
    onFormErrorChangeRef.current?.(node.id, combinedFormError);
  }, [combinedFormError, node.id]);

  useEffect(() => {
    return () => {
      onFormErrorChangeRef.current?.(node.id, null);
    };
  }, [node.id]);

  const commitName = () => {
    if (!editable) {
      return;
    }
    const err = validateNodeName(nameInput, node.id, allNodes);
    if (err) {
      setNameError(err);
      return;
    }
    setNameError(null);
    onRename(node.id, nameInput);
  };

  const showServerAlerts = serverParameterErrors.length > 0 && combinedFormError === null;

  return (
    <>
      <div className={styles.settingsFieldGroup}>
        <label htmlFor={nameId} className={styles.settingsLabel}>
          Name
        </label>
        <input
          ref={nameInputRef}
          id={nameId}
          type="text"
          className={styles.settingsInput}
          value={nameInput}
          disabled={!editable}
          onChange={(event) => {
            setNameInput(event.target.value);
            if (nameError) {
              setNameError(null);
            }
          }}
          onBlur={commitName}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commitName();
            }
          }}
        />
        {nameError ? (
          <p className={styles.settingsFieldError} role="alert">
            {nameError}
          </p>
        ) : null}
      </div>

      <div className={styles.settingsDivider} />

      {showServerAlerts ? (
        <div className={styles.settingsFieldGroup} role="alert">
          {serverParameterErrors.map((msg, idx) => (
            <p key={idx} className={styles.settingsFieldError}>
              {msg}
            </p>
          ))}
        </div>
      ) : null}

      {NODE_TYPE_META[node.type].isWebhook ? (
        versionReadOnly ? (
          <div className={styles.settingsFields}>
            <p className={styles.settingsInfoText}>
              Web addresses are managed in the current draft.
            </p>
          </div>
        ) : (
          <WebhookSettingsFields
            node={node}
            editable={editable}
            workspaceSlug={workspaceSlug}
            workflowId={workflowId}
            publishedInfo={publishedInfo}
            onFlushAutosave={onFlushAutosave}
            onUnauthorized={onUnauthorized}
            loadWebhooks={loadWebhooks}
            createWebhook={createWebhook}
          />
        )
      ) : null}

      {parameterSchema ? (
        <SchemaForm
          schema={parameterSchema}
          nodeId={node.id}
          stepName={node.name}
          parameters={node.parameters}
          editable={editable}
          workspaceSlug={workspaceSlug}
          workflowId={workflowId}
          graph={graph}
          sampleRunId={versionReadOnly ? null : sampleRunId}
          hasSampleRunForNode={versionReadOnly ? false : hasSampleRunForNode}
          onUpdateParameters={onUpdateParameters}
          onLocalErrorChange={setChildError}
          validateExpressions={versionReadOnly ? undefined : validateExpressions}
          previewExpressions={versionReadOnly ? undefined : previewExpressions}
          suggestionSources={suggestionSources}
          onRegisterInsertHandler={onRegisterInsertHandler}
          onDataInsertNotice={onDataInsertNotice}
        />
      ) : (
        <div className={styles.settingsFieldGroup}>
          <p className={styles.settingsFieldError} role="alert">
            Could not load settings
          </p>
          {onRetryLoadNodeTypes ? (
            <div>
              <Button
                type="button"
                variant="secondary"
                loading={loadingNodeTypes}
                onClick={onRetryLoadNodeTypes}
              >
                Retry
              </Button>
            </div>
          ) : null}
        </div>
      )}

      {parameterSchema !== null && schemaAllowsExpressions(parameterSchema) ? (
        <>
          <p className={styles.settingsHint}>
            Insert data with {"{{ }}"}, e.g. {"{{ $json.body.email }}"} or{" "}
            {'{{ $node["Step name"].json.field }}'}.
          </p>
          <p className={styles.settingsHint}>Tip: type {"{{"} to see suggestions.</p>
        </>
      ) : null}
    </>
  );
}

export function StepSettingsPanel(props: StepSettingsPanelProps) {
  const {
    node,
    editable,
    workflowId,
    graph,
    sampleRun = null,
    stepTestsByNodeId,
    stepTest = null,
    stepTestSeq = 0,
    stepTestStarting = false,
    stepProblemReason = null,
    onRunStepTest,
    onClose,
  } = props;
  const insertHandlerRef = useRef<((payload: DataFieldPayload) => string | null) | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const testButtonRef = useRef<HTMLButtonElement | null>(null);
  const [dataInsertNotice, setDataInsertNotice] = useState<string | null>(null);
  const [testPopoverOpen, setTestPopoverOpen] = useState(false);
  const [testInputText, setTestInputText] = useState("{}");
  const [testServerError, setTestServerError] = useState<string | null>(null);

  const meta = NODE_TYPE_META[node.type];
  const showTestButton = editable && !meta.isTrigger && Boolean(onRunStepTest);

  const handleOpenTestPopover = () => {
    setTestServerError(null);
    setTestInputText(
      resolveInitialStepTestInput({
        workflowId: workflowId ?? "",
        graph,
        nodeId: node.id,
        sampleRun,
        stepTestsByNodeId,
      }),
    );
    setTestPopoverOpen(true);
  };

  const handleResetTestInput = () => {
    setTestServerError(null);
    setTestInputText(
      resolveDefaultStepTestInput({
        graph,
        nodeId: node.id,
        sampleRun,
        stepTestsByNodeId,
      }),
    );
  };

  const handleSubmitStepTest = async (payload: Record<string, unknown>, rawText: string) => {
    if (!onRunStepTest || stepTestStarting) {
      return;
    }
    writeStoredStepTestInput(workflowId ?? "", node.id, rawText);
    setTestServerError(null);
    const outcome = await onRunStepTest(node.id, payload, sampleRun?.id ?? null);
    if (outcome.ok) {
      setTestPopoverOpen(false);
    } else if (outcome.errorMessage) {
      setTestServerError(outcome.errorMessage);
    }
  };

  const handleRegisterInsertHandler = useCallback(
    (handler: ((payload: DataFieldPayload) => string | null) | null) => {
      insertHandlerRef.current = handler;
    },
    [],
  );

  const handleInsertField = useCallback((payload: DataFieldPayload): string | null => {
    const fn = insertHandlerRef.current;
    if (!fn) {
      return "Click a setting first, then choose a field";
    }
    return fn(payload);
  }, []);

  const handleClearExternalNotice = useCallback(() => {
    setDataInsertNotice(null);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (document.querySelector('[aria-modal="true"]')) {
        return;
      }
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <aside className={styles.settingsPanel} role="complementary" aria-label="Step settings">
      <div className={styles.settingsPinnedHeader}>
        <div className={styles.settingsHeader}>
          <h2 className={styles.settingsTitle}>{meta.typeLabel}</h2>
          <div className={styles.settingsHeaderActions}>
            {showTestButton ? (
              <div className={styles.stepTestAnchor}>
                <Button
                  ref={testButtonRef}
                  type="button"
                  variant="secondary"
                  disabled={Boolean(stepProblemReason) || stepTestStarting}
                  title={stepProblemReason ?? undefined}
                  aria-description={stepProblemReason ?? undefined}
                  onClick={handleOpenTestPopover}
                >
                  Test this step
                </Button>
                <JsonInputPopover
                  open={testPopoverOpen}
                  title={`Test ${node.name}`}
                  helpText="This runs the step for real. Other steps do not run."
                  textareaLabel="Sample input JSON"
                  submitLabel="Run test"
                  submitting={stepTestStarting}
                  serverError={testServerError}
                  text={testInputText}
                  onTextChange={setTestInputText}
                  onReset={handleResetTestInput}
                  onClose={() => setTestPopoverOpen(false)}
                  onSubmit={(payload, rawText) => {
                    void handleSubmitStepTest(payload, rawText);
                  }}
                  anchorRef={testButtonRef}
                  floating={true}
                  className={styles.stepTestPopover}
                />
              </div>
            ) : null}
            <button
              ref={closeButtonRef}
              type="button"
              className={styles.closeRunButton}
              onClick={onClose}
              aria-label="Close step settings"
              title="Close"
            >
              ✕
            </button>
          </div>
        </div>
      </div>
      <div className={styles.settingsScrollBody}>
        <StepSettingsForm
          key={`${props.node.id}-${props.formResetKey ?? 0}`}
          {...props}
          closeButtonRef={closeButtonRef}
          onRegisterInsertHandler={handleRegisterInsertHandler}
          onDataInsertNotice={setDataInsertNotice}
        />
      </div>
      <DataPanel
        key={props.node.id}
        node={props.node}
        graph={props.graph}
        editable={props.editable}
        versionReadOnly={props.versionReadOnly}
        sampleRun={props.versionReadOnly ? null : sampleRun}
        stepTest={props.versionReadOnly ? null : stepTest}
        stepTestSeq={props.versionReadOnly ? 0 : stepTestSeq}
        latestFinishedRunId={props.versionReadOnly ? null : (props.latestFinishedRunId ?? null)}
        fetchRun={props.versionReadOnly ? undefined : props.fetchRun}
        onSampleRunLoaded={props.versionReadOnly ? undefined : props.onSampleRunLoaded}
        onUnauthorized={props.onUnauthorized}
        onInsertField={props.versionReadOnly ? undefined : handleInsertField}
        externalNotice={props.versionReadOnly ? null : dataInsertNotice}
        onClearExternalNotice={handleClearExternalNotice}
      />
    </aside>
  );
}
