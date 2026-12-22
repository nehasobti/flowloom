"use server";

import { cookies } from "next/headers";
import type { NodeTypeDescriptor } from "@/lib/node-types";
import { listNodeTypes } from "@/lib/server/backend";
import { ACCESS_TOKEN_COOKIE } from "@/lib/server/session-cookies";

export type ListNodeTypesActionResult =
  { ok: true; nodeTypes: NodeTypeDescriptor[] } | { ok: false; unauthorized?: true };

export async function listNodeTypesAction(): Promise<ListNodeTypesActionResult> {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    return { ok: false, unauthorized: true };
  }

  const result = await listNodeTypes(accessToken);
  if (result.kind === "unauthorized") {
    return { ok: false, unauthorized: true };
  }
  if (result.kind !== "ok") {
    return { ok: false };
  }
  return { ok: true, nodeTypes: result.data };
}
