"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { LoginActionState, SignUpActionState, SignUpFieldErrors } from "@/lib/auth-state";
import { login, logout, signUp, type FieldError } from "@/lib/server/backend";
import { buildLoginRedirect, sanitizeRedirectTarget } from "@/lib/server/safe-redirect";
import {
  REFRESH_TOKEN_COOKIE,
  clearSessionCookies,
  setSessionCookies,
} from "@/lib/server/session-cookies";

const UNAVAILABLE_MESSAGE = "Flowloom is unavailable. Try again in a moment.";

function mapSignUpFieldErrors(errors: FieldError[]): SignUpFieldErrors {
  const mapped: SignUpFieldErrors = {};
  for (const err of errors) {
    if (err.code === "invalid_display_name" || err.field === "displayName") {
      mapped.displayName = err.message || "Enter a valid display name";
    } else if (err.code === "invalid_email" || err.field === "email") {
      mapped.email = err.message || "Enter a valid email address";
    } else if (err.code === "invalid_password" || err.field === "password") {
      mapped.password = err.message || "Password must be between 12 and 128 characters";
    }
  }
  return mapped;
}

export async function loginAction(
  prevState: LoginActionState,
  formData: FormData,
): Promise<LoginActionState> {
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const next = sanitizeRedirectTarget(String(formData.get("next") ?? ""));

  const result = await login({ email, password });

  if (result.kind === "ok") {
    const cookieStore = await cookies();
    setSessionCookies(cookieStore, result.data);
    redirect(next);
  }

  if (result.kind === "unauthorized") {
    return {
      email,
      formError: "Email or password is incorrect",
      submissionId: prevState.submissionId + 1,
    };
  }

  return {
    email,
    formError: UNAVAILABLE_MESSAGE,
    submissionId: prevState.submissionId + 1,
  };
}

export async function signUpAction(
  prevState: SignUpActionState,
  formData: FormData,
): Promise<SignUpActionState> {
  const displayName = String(formData.get("displayName") ?? "");
  const email = String(formData.get("email") ?? "");
  const password = String(formData.get("password") ?? "");
  const next = sanitizeRedirectTarget(String(formData.get("next") ?? ""));

  const signUpResult = await signUp({ displayName, email, password });

  if (signUpResult.kind === "fieldErrors") {
    const fieldErrors = mapSignUpFieldErrors(signUpResult.errors);
    const hasMapped = Boolean(fieldErrors.displayName || fieldErrors.email || fieldErrors.password);
    return {
      displayName,
      email,
      fieldErrors,
      formError: hasMapped ? undefined : "Please check the form fields and try again.",
      submissionId: prevState.submissionId + 1,
    };
  }

  if (signUpResult.kind === "conflict") {
    return {
      displayName,
      email,
      fieldErrors: {
        email: "An account with this email already exists",
      },
      submissionId: prevState.submissionId + 1,
    };
  }

  if (signUpResult.kind !== "ok") {
    return {
      displayName,
      email,
      fieldErrors: {},
      formError: UNAVAILABLE_MESSAGE,
      submissionId: prevState.submissionId + 1,
    };
  }

  const loginResult = await login({ email, password });
  if (loginResult.kind === "ok") {
    const cookieStore = await cookies();
    setSessionCookies(cookieStore, loginResult.data);
    redirect(next);
  }

  return {
    displayName,
    email,
    fieldErrors: {},
    formError: UNAVAILABLE_MESSAGE,
    submissionId: prevState.submissionId + 1,
  };
}

async function performLogout(next?: string): Promise<void> {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;
  if (refreshToken) {
    await logout(refreshToken);
  }
  clearSessionCookies(cookieStore);
  redirect(buildLoginRedirect(next));
}

export async function logoutAction(): Promise<void> {
  await performLogout();
}

export async function logoutToInviteAction(): Promise<void> {
  await performLogout("/invite");
}
