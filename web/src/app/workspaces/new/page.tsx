import Link from "next/link";
import { logoutAction } from "@/app/auth/actions";
import { createWorkspaceAction } from "@/app/workspaces/actions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { CreateWorkspaceForm } from "@/components/CreateWorkspaceForm";
import { loadSignedInContext } from "@/lib/server/viewer";
import pageStyles from "@/app/page.module.css";

export default async function NewWorkspacePage() {
  const context = await loadSignedInContext();

  if (context.kind === "unavailable") {
    return (
      <main className={pageStyles.main}>
        <h1 className={pageStyles.title}>Flowloom</h1>
        <div className={pageStyles.unavailable}>
          <p role="alert" className={pageStyles.error}>
            Flowloom is unavailable. Try again in a moment.
          </p>
          <Link href="/workspaces/new" className={pageStyles.retryLink}>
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

  return (
    <AppShell displayName={context.user.displayName} workspaces={context.workspaces}>
      <CreateWorkspaceForm
        action={createWorkspaceAction}
        heading="Create workspace"
        subtitle="Choose a name and URL slug for the new workspace."
      />
    </AppShell>
  );
}
