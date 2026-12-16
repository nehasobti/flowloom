"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { TextField } from "@/components/TextField";
import { INITIAL_SIGNUP_STATE, type SignUpActionState } from "@/lib/auth-state";
import styles from "@/app/auth/auth.module.css";

export interface SignUpFormProps {
  action: (prevState: SignUpActionState, formData: FormData) => Promise<SignUpActionState>;
  next: string;
  initialState?: SignUpActionState;
}

export function SignUpForm({ action, next, initialState = INITIAL_SIGNUP_STATE }: SignUpFormProps) {
  const [state, formAction, isPending] = useActionState(action, initialState);
  const [displayName, setDisplayName] = useState(initialState.displayName);
  const [email, setEmail] = useState(initialState.email);
  const displayNameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.submissionId === 0) {
      return;
    }
    if (passwordRef.current) {
      passwordRef.current.value = "";
    }
    if (state.fieldErrors.displayName) {
      displayNameRef.current?.focus();
    } else if (state.fieldErrors.email) {
      emailRef.current?.focus();
    } else if (state.fieldErrors.password) {
      passwordRef.current?.focus();
    }
  }, [state.submissionId, state.fieldErrors]);

  const loginHref = next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login";

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="signup-heading">
        <header className={styles.header}>
          <h1 id="signup-heading" className={styles.title}>
            Create your Flowloom account
          </h1>
          <p className={styles.subtitle}>Start building and running workflows.</p>
        </header>

        <form action={formAction} className={styles.form} noValidate>
          <input type="hidden" name="next" value={next} />

          {state.formError ? (
            <p role="alert" className={styles.formError}>
              {state.formError}
            </p>
          ) : null}

          <TextField
            ref={displayNameRef}
            label="Display name"
            name="displayName"
            type="text"
            autoComplete="name"
            required
            value={displayName}
            onChange={(event) => setDisplayName(event.target.value)}
            error={state.fieldErrors.displayName}
          />

          <TextField
            ref={emailRef}
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            error={state.fieldErrors.email}
          />

          <TextField
            ref={passwordRef}
            label="Password"
            name="password"
            type="password"
            autoComplete="new-password"
            hint="At least 12 characters"
            required
            error={state.fieldErrors.password}
          />

          <Button type="submit" loading={isPending} className={styles.submitButton}>
            Create account
          </Button>
        </form>

        <p className={styles.footer}>
          Already have an account?{" "}
          <Link href={loginHref} className={styles.link}>
            Sign in
          </Link>
        </p>
      </section>
    </main>
  );
}
