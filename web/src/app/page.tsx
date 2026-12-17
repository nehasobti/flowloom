import Link from "next/link";
import { redirect } from "next/navigation";
import { logoutAction } from "@/app/auth/actions";
import { createWorkspaceAction } from "@/app/workspaces/actions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { CreateWorkspaceForm } from "@/components/CreateWorkspaceForm";
import { loadSignedInContext } from "@/lib/server/viewer";
import styles from "./page.module.css";

export default async function HomePage() {
  const context = await loadSignedInContext();

  if (context.kind === "unavailable") {
    return (
      <main className={styles.main}>
        <h1 className={styles.title}>Flowloom</h1>
        <div className={styles.unavailable}>
          <p role="alert" className={styles.error}>
            Flowloom is unavailable. Try again in a moment.
          </p>
          <Link href="/" className={styles.retryLink}>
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

  const firstWorkspace = context.workspaces[0];
  if (firstWorkspace) {
    redirect(`/w/${firstWorkspace.slug}`);
  }

  return (
    <AppShell displayName={context.user.displayName} workspaces={context.workspaces}>
      <CreateWorkspaceForm
        action={createWorkspaceAction}
        heading="Create your first workspace"
        subtitle="Workspaces organize your workflows, credentials, and team members."
      />
    </AppShell>
  );
}
