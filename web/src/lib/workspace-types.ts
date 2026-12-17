export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";
export type InvitableRole = "admin" | "editor" | "viewer";

export interface WorkspaceItem {
  id: string;
  name: string;
  slug: string;
  role: WorkspaceRole;
  createdAt: string;
}

export interface CreatedInvitationData {
  id: string;
  email: string;
  role: InvitableRole;
  expiresAt: string;
  token: string;
}

export interface CreateWorkspaceFieldErrors {
  name?: string;
  slug?: string;
}

export interface CreateWorkspaceActionState {
  name: string;
  slug: string;
  fieldErrors: CreateWorkspaceFieldErrors;
  formError?: string;
  submissionId: number;
}

export interface InviteMemberFieldErrors {
  email?: string;
  role?: string;
}

export interface InviteMemberActionState {
  email: string;
  role: InvitableRole;
  fieldErrors: InviteMemberFieldErrors;
  formError?: string;
  created?: CreatedInvitationData;
  submissionId: number;
}

export interface AcceptInvitationActionState {
  status: "idle" | "accepted" | "invalid" | "email_mismatch" | "already_member" | "unavailable";
  message?: string;
  workspaceSlug?: string;
  submissionId: number;
}

export const INITIAL_CREATE_WORKSPACE_STATE: CreateWorkspaceActionState = {
  name: "",
  slug: "",
  fieldErrors: {},
  submissionId: 0,
};

export const INITIAL_INVITE_MEMBER_STATE: InviteMemberActionState = {
  email: "",
  role: "editor",
  fieldErrors: {},
  submissionId: 0,
};

export const INITIAL_ACCEPT_INVITATION_STATE: AcceptInvitationActionState = {
  status: "idle",
  submissionId: 0,
};
