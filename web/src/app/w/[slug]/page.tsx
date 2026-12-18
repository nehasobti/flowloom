import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { logoutAction } from "@/app/auth/actions";
import { createWorkflowAction } from "@/app/w/workflow-actions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { WorkflowsView } from "@/components/WorkflowsView";
import { listWorkflows } from "@/lib/server/backend";
import { loadSignedInContext } from "@/lib/server/viewer";
import pageStyles from "@/app/page.module.css";

interface WorkspaceWorkflowsPageProps {
  params: Promise<{ slug: string }>;
}

export default async function WorkspaceWorkflowsPage({ params }: WorkspaceWorkflowsPageProps) {
  const { slug } = await params;
  const context = await loadSignedInContext();

  if (context.kind === "unavailable") {
    return (
      <main className={pageStyles.main}>
        <h1 className={pageStyles.title}>Flowloom</h1>
        <div className={pageStyles.unavailable}>
          <p role="alert" className={pageStyles.error}>
            Flowloom is unavailable. Try again in a moment.
          </p>
          <Link href={`/w/${encodeURIComponent(slug)}`} className={pageStyles.retryLink}>
            Retry
          </Link>
        </div>
        <form action={logoutAction}>
          <Button type="submit" variant="secondary">
            Log out
          </Button>
        </form>
      </main>
    );
  }

  const workspace = context.workspaces.find((item) => item.slug === slug);
  if (!workspace) {
    notFound();
  }

  const workflowsResult = await listWorkflows(context.accessToken, workspace.id);
  if (workflowsResult.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }
  if (workflowsResult.kind === "notFound") {
    notFound();
  }
  if (workflowsResult.kind !== "ok") {
    return (
      <AppShell
        displayName={context.user.displayName}
        workspaces={context.workspaces}
        currentWorkspace={workspace}
        activeNav="workflows"
      >
        <div className={pageStyles.unavailable}>
          <p role="alert" className={pageStyles.error}>
            Flowloom is unavailable. Try again in a moment.
          </p>
          <Link href={`/w/${encodeURIComponent(slug)}`} className={pageStyles.retryLink}>
            Retry
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      displayName={context.user.displayName}
      workspaces={context.workspaces}
      currentWorkspace={workspace}
      activeNav="workflows"
    >
      <WorkflowsView
        workspaceId={workspace.id}
        workspaceSlug={workspace.slug}
        role={workspace.role}
        workflows={workflowsResult.data}
        createAction={createWorkflowAction}
      />
    </AppShell>
  );
}
