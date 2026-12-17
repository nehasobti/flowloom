"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { TextField } from "@/components/TextField";
import { suggestWorkspaceSlug } from "@/lib/slug";
import {
  INITIAL_CREATE_WORKSPACE_STATE,
  type CreateWorkspaceActionState,
} from "@/lib/workspace-types";
import styles from "./WorkspaceForms.module.css";

export interface CreateWorkspaceFormProps {
  action: (
    prevState: CreateWorkspaceActionState,
    formData: FormData,
  ) => Promise<CreateWorkspaceActionState>;
  heading: string;
  subtitle?: string;
  initialState?: CreateWorkspaceActionState;
}

export function CreateWorkspaceForm({
  action,
  heading,
  subtitle,
  initialState = INITIAL_CREATE_WORKSPACE_STATE,
}: CreateWorkspaceFormProps) {
  const [state, formAction, isPending] = useActionState(action, initialState);
  const [name, setName] = useState(initialState.name);
  const [slug, setSlug] = useState(initialState.slug);
  const [slugEdited, setSlugEdited] = useState(Boolean(initialState.slug));
  const nameRef = useRef<HTMLInputElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.submissionId === 0) {
      return;
    }
    if (state.fieldErrors.name) {
      nameRef.current?.focus();
    } else if (state.fieldErrors.slug) {
      slugRef.current?.focus();
    }
  }, [state.submissionId, state.fieldErrors]);

  function handleNameChange(nextName: string) {
    setName(nextName);
    if (!slugEdited) {
      setSlug(suggestWorkspaceSlug(nextName));
    }
  }

  function handleSlugChange(nextSlug: string) {
    setSlugEdited(true);
    setSlug(nextSlug);
  }

  return (
    <section className={styles.card} aria-labelledby="create-workspace-heading">
      <header className={styles.header}>
        <h1 id="create-workspace-heading" className={styles.heading}>
          {heading}
        </h1>
        {subtitle ? <p className={styles.subheading}>{subtitle}</p> : null}
      </header>

      <form action={formAction} className={styles.form} noValidate>
        {state.formError ? (
          <p role="alert" className={styles.formError}>
            {state.formError}
          </p>
        ) : null}

        <TextField
          ref={nameRef}
          label="Workspace name"
          name="name"
          type="text"
          required
          value={name}
          onChange={(event) => handleNameChange(event.target.value)}
          error={state.fieldErrors.name}
        />

        <TextField
          ref={slugRef}
          label="Slug"
          name="slug"
          type="text"
          hint="Lowercase letters, numbers, and hyphens"
          required
          value={slug}
          onChange={(event) => handleSlugChange(event.target.value)}
          error={state.fieldErrors.slug}
        />

        <div className={styles.actions}>
          <Button type="submit" loading={isPending}>
            Create workspace
          </Button>
        </div>
      </form>
    </section>
  );
}
