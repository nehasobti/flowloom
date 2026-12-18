import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { logoutAction } from "@/app/auth/actions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { WorkflowCanvasView } from "@/components/canvas/WorkflowCanvasView";
import { getWorkflow } from "@/lib/server/backend";
import { loadSignedInContext } from "@/lib/server/viewer";
import { isUuid } from "@/lib/workflow-types";
import pageStyles from "@/app/page.module.css";

interface WorkflowCanvasPageProps {
  params: Promise<{ slug: string; workflowId: string }>;
}

export default async function WorkflowCanvasPage({ params }: WorkflowCanvasPageProps) {
  const { slug, workflowId } = await params;

  if (!isUuid(workflowId)) {
    notFound();
  }

  const context = await loadSignedInContext();

  if (context.kind === "unavailable") {
    return (
      <main className={pageStyles.main}>
        <h1 className={pageStyles.title}>Flowloom</h1>
        <div className={pageStyles.unavailable}>
          <p role="alert" className={pageStyles.error}>
            Flowloom is unavailable. Try again in a moment.
          </p>
          <Link
            href={`/w/${encodeURIComponent(slug)}/workflows/${encodeURIComponent(workflowId)}`}
            className={pageStyles.retryLink}
          >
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

  const workflowResult = await getWorkflow(context.accessToken, workspace.id, workflowId);

  if (workflowResult.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }
  if (workflowResult.kind === "notFound") {
    notFound();
  }
  if (workflowResult.kind === "forbidden") {
    return (
      <AppShell
        displayName={context.user.displayName}
        workspaces={context.workspaces}
        currentWorkspace={workspace}
        activeNav="workflows"
      >
        <div className={pageStyles.unavailable}>
          <h1>You don&apos;t have access</h1>
          <p>You do not have permission to view this workflow.</p>
          <Link href={`/w/${encodeURIComponent(slug)}`} className={pageStyles.retryLink}>
            Back to Workflows
          </Link>
        </div>
      </AppShell>
    );
  }
  if (workflowResult.kind !== "ok") {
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
          <Link
            href={`/w/${encodeURIComponent(slug)}/workflows/${encodeURIComponent(workflowId)}`}
            className={pageStyles.retryLink}
          >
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
      fullBleed
    >
      <WorkflowCanvasView workspaceSlug={workspace.slug} workflow={workflowResult.data} />
    </AppShell>
  );
}
