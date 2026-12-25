"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { getFocusableElements, isElementFocusable, trapTabKeyInContainer } from "@/lib/focus-trap";
import styles from "./WorkflowCanvas.module.css";

export const PUBLISH_MESSAGE_MAX_CHARS = 500;
const CHAR_COUNT_WARNING_THRESHOLD = 400;

export type PublishDialogSubmitResult = { ok: true } | { ok: false; code: string; message: string };

export interface PublishDialogProps {
  open: boolean;
  hasWebhookTrigger: boolean;
  onClose: () => void;
  onPublish: (message: string | null) => Promise<PublishDialogSubmitResult>;
  onRestoreFocus?: () => void;
}

function findFallbackFocusTarget(excludeContainer: HTMLElement | null): HTMLElement | null {
  if (typeof document === "undefined") {
    return null;
  }
  const candidates = getFocusableElements(document.body);
  for (const el of candidates) {
    if (!excludeContainer?.contains(el) && isElementFocusable(el)) {
      return el;
    }
  }
  return null;
}

function PublishDialogBody({
  hasWebhookTrigger,
  onClose,
  onPublish,
  onRestoreFocus,
}: Omit<PublishDialogProps, "open">) {
  const titleId = useId();
  const textareaId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const submittingRef = useRef(false);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onRestoreFocusRef = useRef(onRestoreFocus);

  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);

  useEffect(() => {
    onRestoreFocusRef.current = onRestoreFocus;
  }, [onRestoreFocus]);

  useEffect(() => {
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    textareaRef.current?.focus();

    return () => {
      if (onRestoreFocusRef.current) {
        onRestoreFocusRef.current();
        return;
      }
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      requestAnimationFrame(() => {
        if (isElementFocusable(prev)) {
          prev.focus();
          return;
        }
        const fallback = findFallbackFocusTarget(null);
        fallback?.focus();
      });
    };
  }, []);

  const charCount = Array.from(message).length;
  const trimmedCharCount = Array.from(message.trim()).length;
  const showCharCount = charCount >= CHAR_COUNT_WARNING_THRESHOLD;
  const isOverLimit = trimmedCharCount > PUBLISH_MESSAGE_MAX_CHARS;

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current) {
      return;
    }
    const trimmed = message.trim();
    if (Array.from(trimmed).length > PUBLISH_MESSAGE_MAX_CHARS) {
      setError({
        code: "invalid_message",
        message: "Message must be at most 500 characters.",
      });
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    // Keep focus inside the dialog container while inputs and buttons are disabled.
    dialogRef.current?.focus();
    try {
      const result = await onPublish(trimmed.length === 0 ? null : trimmed);
      if (result.ok) {
        onClose();
      } else {
        setError({ code: result.code, message: result.message });
      }
    } catch {
      setError({
        code: "unavailable",
        message: "Flowloom is unavailable. Try again in a moment.",
      });
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }, [message, onClose, onPublish]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        if (!submittingRef.current) {
          onClose();
        }
        return;
      }
      if (event.key === "Tab" && dialogRef.current) {
        event.stopPropagation();
        event.stopImmediatePropagation();
        trapTabKeyInContainer(event, dialogRef.current);
        return;
      }
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        event.stopPropagation();
        event.stopImmediatePropagation();
        void handleSubmit();
      }
    };
    document.addEventListener("keydown", handleKeyDown, true);
    return () => {
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [handleSubmit, onClose]);

  return (
    <div
      className={styles.modalBackdrop}
      role="presentation"
      onMouseDown={(event) => {
        event.nativeEvent.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.target === event.currentTarget && !submitting) {
          event.preventDefault();
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={styles.publishDialog}
        onClick={() => {
          if (!dialogRef.current?.contains(document.activeElement)) {
            if (submitting) {
              dialogRef.current?.focus();
            } else {
              textareaRef.current?.focus();
            }
          }
        }}
      >
        <div className={styles.publishDialogHeader}>
          <h2 id={titleId} className={styles.publishDialogTitle}>
            Publish workflow
          </h2>
        </div>

        <div className={styles.publishDialogBody}>
          {hasWebhookTrigger ? (
            <p className={styles.publishWebhookNote}>
              Live web address calls will use this version.
            </p>
          ) : null}

          <div className={styles.publishFieldGroup}>
            <div className={styles.publishLabelRow}>
              <label htmlFor={textareaId} className={styles.settingsLabel}>
                What changed? (optional)
              </label>
              {showCharCount ? (
                <span
                  className={isOverLimit ? styles.publishCharCountOver : styles.publishCharCount}
                  aria-live="polite"
                >
                  {charCount} / {PUBLISH_MESSAGE_MAX_CHARS}
                </span>
              ) : null}
            </div>
            <textarea
              ref={textareaRef}
              id={textareaId}
              className={styles.publishTextarea}
              rows={4}
              value={message}
              disabled={submitting}
              placeholder="Summarize what changed in this version…"
              onChange={(event) => {
                setMessage(event.target.value);
                if (error?.code === "invalid_message") {
                  setError(null);
                }
              }}
            />
          </div>

          {error ? (
            <div role="alert" className={styles.publishErrorBox}>
              {error.code === "revision_conflict" ? (
                <button
                  type="button"
                  className={styles.saveStatusAction}
                  onClick={() => window.location.reload()}
                >
                  {error.message}
                </button>
              ) : (
                <span>{error.message}</span>
              )}
            </div>
          ) : null}
        </div>

        <div className={styles.publishDialogFooter}>
          <Button type="button" variant="secondary" disabled={submitting} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={submitting}
            loading={submitting}
            onClick={() => void handleSubmit()}
          >
            Publish
          </Button>
        </div>
      </div>
    </div>
  );
}

export function PublishDialog({ open, ...rest }: PublishDialogProps) {
  if (!open) {
    return null;
  }
  return <PublishDialogBody {...rest} />;
}
