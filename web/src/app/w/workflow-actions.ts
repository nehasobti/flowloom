"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createWorkflow, saveWorkflowDraft } from "@/lib/server/backend";
import { ACCESS_TOKEN_COOKIE } from "@/lib/server/session-cookies";
import {
  EXAMPLE_LEAD_ROUTING_GRAPH,
  type CreateWorkflowActionState,
  type WorkflowTemplateChoice,
} from "@/lib/workflow-types";

const UNAVAILABLE_MESSAGE = "Flowloom is unavailable. Try again in a moment.";

function parseTemplateChoice(raw: string): WorkflowTemplateChoice {
  return raw === "lead-routing" ? "lead-routing" : "blank";
}

export async function createWorkflowAction(
  prevState: CreateWorkflowActionState,
  formData: FormData,
): Promise<CreateWorkflowActionState> {
  const workspaceId = String(formData.get("workspaceId") ?? "");
  const workspaceSlug = String(formData.get("workspaceSlug") ?? "");
  const rawName = String(formData.get("name") ?? "");
  const trimmedName = rawName.trim();
  const template = parseTemplateChoice(String(formData.get("template") ?? "blank"));

  const accessToken = (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
  if (!accessToken) {
    redirect("/login");
  }

  const codePointLength = Array.from(trimmedName).length;
  if (codePointLength < 1 || codePointLength > 100) {
    return {
      name: rawName,
      template,
      fieldError: "Workflow name must be between 1 and 100 characters.",
      submissionId: prevState.submissionId + 1,
    };
  }

  const created = await createWorkflow(accessToken, workspaceId, trimmedName);

  if (created.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }
  if (created.kind === "fieldErrors") {
    const nameErr = created.errors.find((e) => e.field === "name" || e.code === "invalid_name");
    return {
      name: rawName,
      template,
      fieldError: nameErr?.message ?? "Enter a valid workflow name.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (created.kind === "forbidden") {
    return {
      name: rawName,
      template,
      formError: "You do not have permission to create workflows in this workspace.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (created.kind === "notFound") {
    return {
      name: rawName,
      template,
      formError: "Workspace not found.",
      submissionId: prevState.submissionId + 1,
    };
  }
  if (created.kind !== "ok") {
    return {
      name: rawName,
      template,
      formError: UNAVAILABLE_MESSAGE,
      submissionId: prevState.submissionId + 1,
    };
  }

  if (template === "lead-routing") {
    const saved = await saveWorkflowDraft(accessToken, workspaceId, created.data.id, {
      name: created.data.name,
      revision: created.data.revision,
      graph: EXAMPLE_LEAD_ROUTING_GRAPH,
    });
    if (saved.kind === "unauthorized") {
      redirect("/auth/clear-session");
    }
    if (saved.kind !== "ok") {
      return {
        name: rawName,
        template,
        formError: UNAVAILABLE_MESSAGE,
        submissionId: prevState.submissionId + 1,
      };
    }
  }

  redirect(`/w/${encodeURIComponent(workspaceSlug)}/workflows/${created.data.id}`);
}
