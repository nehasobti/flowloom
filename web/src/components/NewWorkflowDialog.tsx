"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import type { CreateWorkflowActionState, WorkflowTemplateChoice } from "@/lib/workflow-types";
import { Button } from "./Button";
import { TextField } from "./TextField";
import styles from "./NewWorkflowDialog.module.css";

export type CreateWorkflowAction = (
  prevState: CreateWorkflowActionState,
  formData: FormData,
) => Promise<CreateWorkflowActionState>;

export interface NewWorkflowDialogProps {
  open: boolean;
  onClose: () => void;
  workspaceId: string;
  workspaceSlug: string;
  action: CreateWorkflowAction;
}

const INITIAL_STATE: CreateWorkflowActionState = {
  name: "",
  template: "blank",
  submissionId: 0,
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(
    container.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    ),
  );
}

export function NewWorkflowDialog({
  open,
  onClose,
  workspaceId,
  workspaceSlug,
  action,
}: NewWorkflowDialogProps) {
  const [state, formAction, isPending] = useActionState(action, INITIAL_STATE);
  const [name, setName] = useState("");
  const [template, setTemplate] = useState<WorkflowTemplateChoice>("blank");
  const [clientError, setClientError] = useState<string | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) {
      return;
    }
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    nameInputRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        const focusable = getFocusableElements(dialogRef.current);
        if (focusable.length === 0) {
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (!first || !last) {
          return;
        }
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  const displayedFieldError = clientError ?? state.fieldError;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const trimmed = name.trim();
    const len = Array.from(trimmed).length;
    if (len < 1 || len > 100) {
      event.preventDefault();
      setClientError("Workflow name must be between 1 and 100 characters.");
      nameInputRef.current?.focus();
      return;
    }
    setClientError(undefined);
  }

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={styles.dialog}
      >
        <div className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            New workflow
          </h2>
          <button
            type="button"
            className={styles.closeButton}
            onClick={onClose}
            aria-label="Close dialog"
          >
            ×
          </button>
        </div>

        <form action={formAction} onSubmit={handleSubmit} className={styles.form} noValidate>
          <input type="hidden" name="workspaceId" value={workspaceId} />
          <input type="hidden" name="workspaceSlug" value={workspaceSlug} />

          {state.formError ? (
            <p role="alert" className={styles.formError}>
              {state.formError}
            </p>
          ) : null}

          <TextField
            ref={nameInputRef}
            label="Workflow name"
            name="name"
            value={name}
            onChange={(event) => {
              setName(event.target.value);
              if (clientError) {
                setClientError(undefined);
              }
            }}
            placeholder="e.g. Lead routing"
            maxLength={100}
            error={displayedFieldError}
            required
          />

          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>Start from</legend>
            <label
              className={
                template === "blank" ? `${styles.option} ${styles.optionSelected}` : styles.option
              }
            >
              <input
                type="radio"
                name="template"
                value="blank"
                checked={template === "blank"}
                onChange={() => setTemplate("blank")}
                className={styles.radio}
              />
              <span className={styles.optionBody}>
                <span className={styles.optionTitle}>Blank</span>
                <span className={styles.optionHint}>Start with an empty canvas.</span>
              </span>
            </label>

            <label
              className={
                template === "lead-routing"
                  ? `${styles.option} ${styles.optionSelected}`
                  : styles.option
              }
            >
              <input
                type="radio"
                name="template"
                value="lead-routing"
                checked={template === "lead-routing"}
                onChange={() => setTemplate("lead-routing")}
                className={styles.radio}
              />
              <span className={styles.optionBody}>
                <span className={styles.optionTitle}>Example: lead routing</span>
                <span className={styles.optionHint}>
                  5-step workflow branching VIP and standard deals.
                </span>
              </span>
            </label>
          </fieldset>

          <div className={styles.actions}>
            <Button type="button" variant="secondary" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={isPending}>
              Create workflow
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
