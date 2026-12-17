"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  acceptInvitation,
  createInvitation,
  createWorkspace,
  listWorkspaces,
  type FieldError,
} from "@/lib/server/backend";
import { ACCESS_TOKEN_COOKIE } from "@/lib/server/session-cookies";
import type {
  AcceptInvitationActionState,
  CreateWorkspaceActionState,
  CreateWorkspaceFieldErrors,
  InvitableRole,
  InviteMemberActionState,
  InviteMemberFieldErrors,
} from "@/lib/workspace-types";

const UNAVAILABLE_MESSAGE = "Flowloom is unavailable. Try again in a moment.";

function mapCreateWorkspaceErrors(errors: FieldError[]): CreateWorkspaceFieldErrors {
  const mapped: CreateWorkspaceFieldErrors = {};
  for (const err of errors) {
    if (err.code === "invalid_name" || err.field === "name") {
      mapped.name = err.message || "Enter a valid workspace name";
    } else if (err.code === "invalid_slug" || err.field === "slug") {
      mapped.slug = err.message || "Use lowercase letters, numbers, and hyphens";
    }
  }
  return mapped;
}

function mapInviteErrors(errors: FieldError[]): InviteMemberFieldErrors {
  const mapped: InviteMemberFieldErrors = {};
  for (const err of errors) {
    if (err.code === "invalid_email" || err.field === "email") {
      mapped.email = err.message || "Enter a valid email address";
    } else if (err.code === "invalid_role" || err.field === "role") {
      mapped.role = err.message || "Choose admin, editor, or viewer";
    }
  }
  return mapped;
}

function parseInvitableRole(raw: string): InvitableRole {
  if (raw === "admin" || raw === "editor" || raw === "viewer") {
    return raw;
  }
  return "editor";
}

export async function createWorkspaceAction(
  prevState: CreateWorkspaceActionState,
  formData: FormData,
): Promise<CreateWorkspaceActionState> {
  const name = String(formData.get("name") ?? "");
  const slug = String(formData.get("slug") ?? "");
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const result = await createWorkspace(accessToken, { name, slug });

  if (result.kind === "ok") {
    redirect(`/w/${result.data.slug}`);
  }
  if (result.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }
  if (result.kind === "fieldErrors") {
    const fieldErrors = mapCreateWorkspaceErrors(result.errors);
    const hasMapped = Boolean(fieldErrors.name || fieldErrors.slug);
    return {
      name,
      slug,
      fieldErrors,
      formError: hasMapped ? undefined : "Please check the form fields and try again.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "conflict") {
    return {
      name,
      slug,
      fieldErrors: { slug: "This slug is already taken" },
      submissionId: prevState.submissionId + 1,
    };
  }

  return {
    name,
    slug,
    fieldErrors: {},
    formError: UNAVAILABLE_MESSAGE,
    submissionId: prevState.submissionId + 1,
  };
}

export async function inviteMemberAction(
  prevState: InviteMemberActionState,
  formData: FormData,
): Promise<InviteMemberActionState> {
  const workspaceId = String(formData.get("workspaceId") ?? "");
  const email = String(formData.get("email") ?? "");
  const role = parseInvitableRole(String(formData.get("role") ?? "editor"));
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;

  if (!accessToken) {
    redirect("/login");
  }

  const result = await createInvitation(accessToken, workspaceId, { email, role });

  if (result.kind === "ok") {
    return {
      email: "",
      role: "editor",
      fieldErrors: {},
      created: result.data,
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }
  if (result.kind === "fieldErrors") {
    const fieldErrors = mapInviteErrors(result.errors);
    const hasMapped = Boolean(fieldErrors.email || fieldErrors.role);
    return {
      email,
      role,
      fieldErrors,
      formError: hasMapped ? undefined : "Please check the invitation fields and try again.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "conflict") {
    return {
      email,
      role,
      fieldErrors: { email: "This email is already a member of this workspace." },
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "forbidden") {
    return {
      email,
      role,
      fieldErrors: {},
      formError: "You do not have permission to invite members to this workspace.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "notFound") {
    return {
      email,
      role,
      fieldErrors: {},
      formError: "Workspace not found.",
      submissionId: prevState.submissionId + 1,
    };
  }

  return {
    email,
    role,
    fieldErrors: {},
    formError: UNAVAILABLE_MESSAGE,
    submissionId: prevState.submissionId + 1,
  };
}

export async function acceptInvitationAction(
  prevState: AcceptInvitationActionState,
  formData: FormData,
): Promise<AcceptInvitationActionState> {
  const token = String(formData.get("token") ?? "");
  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;

  if (!accessToken) {
    redirect("/login?next=%2Finvite");
  }

  const result = await acceptInvitation(accessToken, token);

  if (result.kind === "ok") {
    return {
      status: "accepted",
      workspaceSlug: result.data.slug,
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }
  if (result.kind === "invalid") {
    return {
      status: "invalid",
      message: "This invitation is invalid, already used or expired.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "forbidden") {
    return {
      status: "email_mismatch",
      message:
        "This invitation was sent to a different email address. Sign out and sign in with that address.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (result.kind === "conflict") {
    const workspaces = await listWorkspaces(accessToken);
    const singleSlug =
      workspaces.kind === "ok" && workspaces.data.length === 1
        ? workspaces.data[0]?.slug
        : undefined;
    return {
      status: "already_member",
      message: "You are already a member of this workspace.",
      workspaceSlug: singleSlug,
      submissionId: prevState.submissionId + 1,
    };
  }

  return {
    status: "unavailable",
    message: UNAVAILABLE_MESSAGE,
    submissionId: prevState.submissionId + 1,
  };
}
