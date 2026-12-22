import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { logoutAction } from "@/app/auth/actions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { WorkflowCanvasView } from "@/components/canvas/WorkflowCanvasView";
import { canStartRuns, type RunDetailResponse, type RunSummaryResponse } from "@/lib/run-types";
import { getRun, getWorkflow, listNodeTypes, listRuns } from "@/lib/server/backend";
import { loadSignedInContext } from "@/lib/server/viewer";
import { isUuid } from "@/lib/workflow-types";
import pageStyles from "@/app/page.module.css";

interface WorkflowCanvasPageProps {
  params: Promise<{ slug: string; workflowId: string }>;
  searchParams: Promise<{ run?: string | string[] }>;
}

export default async function WorkflowCanvasPage({
  params,
  searchParams,
}: WorkflowCanvasPageProps) {
  const { slug, workflowId } = await params;
  const resolvedSearchParams = await searchParams;
  const rawRunParam = Array.isArray(resolvedSearchParams.run)
    ? resolvedSearchParams.run[0]
    : resolvedSearchParams.run;
  const initialRunId = rawRunParam && isUuid(rawRunParam) ? rawRunParam : null;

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

  const [runsResult, initialRunResult, nodeTypesResult] = await Promise.all([
    listRuns(context.accessToken, workspace.id, workflowId),
    initialRunId ? getRun(context.accessToken, workspace.id, workflowId, initialRunId) : null,
    listNodeTypes(context.accessToken),
  ]);

  if (
    runsResult.kind === "unauthorized" ||
    (initialRunResult !== null && initialRunResult.kind === "unauthorized") ||
    nodeTypesResult.kind === "unauthorized"
  ) {
    redirect("/auth/clear-session");
  }

  const initialRuns: RunSummaryResponse[] = runsResult.kind === "ok" ? runsResult.data : [];
  const initialRunDetail: RunDetailResponse | null =
    initialRunResult && initialRunResult.kind === "ok" ? initialRunResult.data : null;
  const initialNodeTypes = nodeTypesResult.kind === "ok" ? nodeTypesResult.data : null;

  return (
    <AppShell
      displayName={context.user.displayName}
      workspaces={context.workspaces}
      currentWorkspace={workspace}
      activeNav="workflows"
      fullBleed
    >
      <WorkflowCanvasView
        workspaceId={workspace.id}
        workspaceSlug={workspace.slug}
        workflow={workflowResult.data}
        canRun={canStartRuns(workspace.role)}
        initialNodeTypes={initialNodeTypes}
        initialRuns={initialRuns}
        initialRunId={initialRunId}
        initialRunDetail={initialRunDetail}
      />
    </AppShell>
  );
}
