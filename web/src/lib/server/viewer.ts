import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { WorkspaceItem } from "@/lib/workspace-types";
import { getMe, listWorkspaces, type UserProfile } from "./backend";
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "./session-cookies";

export type SignedInContext =
  | { kind: "ok"; accessToken: string; user: UserProfile; workspaces: WorkspaceItem[] }
  | { kind: "unavailable" };

export async function loadSignedInContext(): Promise<SignedInContext> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;

  if (!accessToken && !refreshToken) {
    redirect("/login");
  }

  if (!accessToken) {
    return { kind: "unavailable" };
  }

  const [meResult, workspacesResult] = await Promise.all([
    getMe(accessToken),
    listWorkspaces(accessToken),
  ]);

  if (meResult.kind === "unauthorized" || workspacesResult.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }

  if (meResult.kind !== "ok" || workspacesResult.kind !== "ok") {
    return { kind: "unavailable" };
  }

  return {
    kind: "ok",
    accessToken,
    user: meResult.data,
    workspaces: workspacesResult.data,
  };
}
