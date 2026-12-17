"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useSyncExternalStore } from "react";
import { Button } from "@/components/Button";
import {
  INVITE_STORAGE_KEY,
  extractInviteTokenFromHash,
  isValidInviteToken,
} from "@/lib/invite-token";
import {
  INITIAL_ACCEPT_INVITATION_STATE,
  type AcceptInvitationActionState,
} from "@/lib/workspace-types";
import authStyles from "@/app/auth/auth.module.css";
import styles from "./invite.module.css";

export interface InviteAcceptViewProps {
  isSignedIn: boolean;
  displayName?: string;
  acceptAction: (
    prevState: AcceptInvitationActionState,
    formData: FormData,
  ) => Promise<AcceptInvitationActionState>;
  logoutAction?: () => Promise<void>;
  initialState?: AcceptInvitationActionState;
}

const LOADING_SENTINEL = "__loading__";
let capturedToken: string | null = null;
const tokenListeners = new Set<() => void>();

function notifyTokenListeners(): void {
  for (const listener of tokenListeners) {
    listener();
  }
}

function getServerTokenSnapshot(): string {
  return LOADING_SENTINEL;
}

function getClientTokenSnapshot(): string {
  if (typeof window === "undefined") {
    return LOADING_SENTINEL;
  }
  const hash = window.location.hash;
  if (hash) {
    return extractInviteTokenFromHash(hash) ?? "";
  }
  if (capturedToken && isValidInviteToken(capturedToken)) {
    return capturedToken;
  }
  try {
    const stored = window.sessionStorage.getItem(INVITE_STORAGE_KEY);
    return isValidInviteToken(stored) ? stored : "";
  } catch {
    return "";
  }
}

function subscribeToken(onStoreChange: () => void): () => void {
  tokenListeners.add(onStoreChange);
  const handleChange = () => onStoreChange();
  window.addEventListener("hashchange", handleChange);
  window.addEventListener("storage", handleChange);
  return () => {
    tokenListeners.delete(onStoreChange);
    window.removeEventListener("hashchange", handleChange);
    window.removeEventListener("storage", handleChange);
  };
}

export function InviteAcceptView({
  isSignedIn,
  displayName,
  acceptAction,
  logoutAction,
  initialState = INITIAL_ACCEPT_INVITATION_STATE,
}: InviteAcceptViewProps) {
  const router = useRouter();
  const [state, formAction, isPending] = useActionState(acceptAction, initialState);
  const tokenSnapshot = useSyncExternalStore(
    subscribeToken,
    getClientTokenSnapshot,
    getServerTokenSnapshot,
  );

  useEffect(() => {
    const hash = window.location.hash;
    if (!hash) {
      return;
    }
    const parsed = extractInviteTokenFromHash(hash);
    capturedToken = parsed;
    if (parsed) {
      try {
        window.sessionStorage.setItem(INVITE_STORAGE_KEY, parsed);
      } catch {
        // Storage unavailable; keep token in memory.
      }
    }
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    notifyTokenListeners();
  }, []);

  useEffect(() => {
    if (state.status === "accepted" && state.workspaceSlug) {
      capturedToken = null;
      try {
        window.sessionStorage.removeItem(INVITE_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
      router.push(`/w/${state.workspaceSlug}`);
      return;
    }
    if (state.status === "invalid") {
      capturedToken = null;
      try {
        window.sessionStorage.removeItem(INVITE_STORAGE_KEY);
      } catch {
        // Ignore storage errors.
      }
    }
  }, [state.status, state.workspaceSlug, router]);

  const isLoading = tokenSnapshot === LOADING_SENTINEL;
  const token = !isLoading && isValidInviteToken(tokenSnapshot) ? tokenSnapshot : null;

  return (
    <main className={authStyles.page}>
      <section className={authStyles.card} aria-labelledby="invite-heading">
        <header className={authStyles.header}>
          <h1 id="invite-heading" className={authStyles.title}>
            Workspace invitation
          </h1>
          {isSignedIn && displayName ? (
            <p className={authStyles.subtitle}>Signed in as {displayName}.</p>
          ) : null}
        </header>

        {isLoading ? (
          <p className={authStyles.subtitle}>Checking invitation link...</p>
        ) : !token ? (
          <p role="alert" className={authStyles.formError}>
            This invitation link is not valid.
          </p>
        ) : !isSignedIn ? (
          <div className={styles.actions}>
            <p className={authStyles.subtitle}>
              Sign in or create an account with the invited email address to accept.
            </p>
            <div className={styles.linkRow}>
              <Link href="/login?next=%2Finvite" className={styles.primaryLink}>
                Sign in
              </Link>
              <Link href="/signup?next=%2Finvite" className={styles.secondaryLink}>
                Create an account
              </Link>
            </div>
          </div>
        ) : (
          <div className={styles.actions}>
            {state.message ? (
              <p role="alert" className={authStyles.formError}>
                {state.message}
              </p>
            ) : null}

            {state.status === "already_member" ? (
              <Link
                href={state.workspaceSlug ? `/w/${state.workspaceSlug}` : "/"}
                className={authStyles.link}
              >
                Go to workspace
              </Link>
            ) : null}

            {state.status === "email_mismatch" && logoutAction ? (
              <form action={logoutAction}>
                <Button type="submit" variant="secondary">
                  Log out
                </Button>
              </form>
            ) : null}

            {state.status !== "already_member" ? (
              <form action={formAction}>
                <input type="hidden" name="token" value={token} />
                <Button type="submit" loading={isPending} className={authStyles.submitButton}>
                  Accept invitation
                </Button>
              </form>
            ) : null}
          </div>
        )}
      </section>
    </main>
  );
}
