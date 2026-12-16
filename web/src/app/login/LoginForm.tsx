"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import { Button } from "@/components/Button";
import { TextField } from "@/components/TextField";
import { INITIAL_LOGIN_STATE, type LoginActionState } from "@/lib/auth-state";
import styles from "@/app/auth/auth.module.css";

export interface LoginFormProps {
  action: (prevState: LoginActionState, formData: FormData) => Promise<LoginActionState>;
  next: string;
  initialState?: LoginActionState;
}

export function LoginForm({ action, next, initialState = INITIAL_LOGIN_STATE }: LoginFormProps) {
  const [state, formAction, isPending] = useActionState(action, initialState);
  const [email, setEmail] = useState(initialState.email);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (state.submissionId === 0) {
      return;
    }
    if (passwordRef.current) {
      passwordRef.current.value = "";
    }
    if (state.formError) {
      emailRef.current?.focus();
    }
  }, [state.submissionId, state.formError]);

  const signUpHref = next && next !== "/" ? `/signup?next=${encodeURIComponent(next)}` : "/signup";

  return (
    <main className={styles.page}>
      <section className={styles.card} aria-labelledby="login-heading">
        <header className={styles.header}>
          <h1 id="login-heading" className={styles.title}>
            Sign in to Flowloom
          </h1>
          <p className={styles.subtitle}>Enter your email and password to continue.</p>
        </header>

        <form action={formAction} className={styles.form} noValidate>
          <input type="hidden" name="next" value={next} />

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
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />

          <TextField
            ref={passwordRef}
            label="Password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
          />

          <Button type="submit" loading={isPending} className={styles.submitButton}>
            Sign in
          </Button>
        </form>

        <p className={styles.footer}>
          Don&apos;t have an account?{" "}
          <Link href={signUpHref} className={styles.link}>
            Create one
          </Link>
        </p>
      </section>
    </main>
  );
}
