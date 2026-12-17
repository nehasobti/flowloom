"use client";

import { useActionState, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { TextField } from "@/components/TextField";
import {
  INITIAL_INVITE_MEMBER_STATE,
  type InviteMemberActionState,
  type WorkspaceRole,
} from "@/lib/workspace-types";
import styles from "./WorkspaceForms.module.css";

export interface InviteMemberFormProps {
  workspaceId: string;
  currentRole: WorkspaceRole;
  action: (
    prevState: InviteMemberActionState,
    formData: FormData,
  ) => Promise<InviteMemberActionState>;
  initialState?: InviteMemberActionState;
}

function formatExpiryDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return parsed.toISOString().slice(0, 10);
}

export function InviteMemberForm({
  workspaceId,
  currentRole,
  action,
  initialState = INITIAL_INVITE_MEMBER_STATE,
}: InviteMemberFormProps) {
  const [state, formAction, isPending] = useActionState(action, initialState);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const roleId = useId();

  useEffect(() => {
    if (state.submissionId === 0) {
      return;
    }
    if (state.fieldErrors.email) {
      emailRef.current?.focus();
    }
  }, [state.submissionId, state.fieldErrors.email]);

  if (currentRole !== "owner" && currentRole !== "admin") {
    return null;
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const inviteLink = state.created ? `${origin}/invite#${state.created.token}` : null;
  const copied = Boolean(state.created && copiedToken === state.created.token);

  async function handleCopy() {
    if (!inviteLink || !state.created || typeof navigator === "undefined" || !navigator.clipboard) {
      return;
    }
    try {
      await navigator.clipboard.writeText(inviteLink);
      setCopiedToken(state.created.token);
    } catch {
      // Clipboard access denied; user can still select and copy the read-only input.
    }
  }

  return (
    <section className={styles.card} aria-labelledby="invite-member-heading">
      <header className={styles.header}>
        <h2 id="invite-member-heading" className={styles.heading}>
          Invite a member
        </h2>
        <p className={styles.subheading}>
          Create a one-time invitation link to share with a teammate.
        </p>
      </header>

      <form key={state.submissionId} action={formAction} className={styles.form} noValidate>
        <input type="hidden" name="workspaceId" value={workspaceId} />

        {state.formError ? (
          <p role="alert" className={styles.formError}>
            {state.formError}
          </p>
        ) : null}

        <TextField
          ref={emailRef}
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          defaultValue={state.email}
          error={state.fieldErrors.email}
        />

        <div className={styles.selectField}>
          <label htmlFor={roleId} className={styles.selectLabel}>
            Role
          </label>
          <select id={roleId} name="role" className={styles.select} defaultValue={state.role}>
            <option value="admin">admin</option>
            <option value="editor">editor</option>
            <option value="viewer">viewer</option>
          </select>
          {state.fieldErrors.role ? (
            <p role="alert" className={styles.fieldError}>
              {state.fieldErrors.role}
            </p>
          ) : null}
        </div>

        <div className={styles.actions}>
          <Button type="submit" loading={isPending}>
            Create invitation link
          </Button>
        </div>
      </form>

      {state.created && inviteLink ? (
        <div className={styles.inviteResult}>
          <div className={styles.inviteRow}>
            <input
              type="text"
              readOnly
              value={inviteLink}
              aria-label="Invitation link"
              className={styles.inviteInput}
            />
            <Button type="button" variant="secondary" onClick={handleCopy}>
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className={styles.inviteNote}>
            This link works once and expires on {formatExpiryDate(state.created.expiresAt)}. Anyone
            with the link can see it was meant for {state.created.email}.
          </p>
        </div>
      ) : null}
    </section>
  );
}
