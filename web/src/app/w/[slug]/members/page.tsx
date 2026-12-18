import Link from "next/link";
import { notFound } from "next/navigation";
import { logoutAction } from "@/app/auth/actions";
import { inviteMemberAction } from "@/app/workspaces/actions";
import { AppShell } from "@/components/AppShell";
import { Button } from "@/components/Button";
import { InviteMemberForm } from "@/components/InviteMemberForm";
import { loadSignedInContext } from "@/lib/server/viewer";
import pageStyles from "@/app/page.module.css";
import styles from "../page.module.css";

interface WorkspaceMembersPageProps {
  params: Promise<{ slug: string }>;
}

export default async function WorkspaceMembersPage({ params }: WorkspaceMembersPageProps) {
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
          <Link href={`/w/${encodeURIComponent(slug)}/members`} className={pageStyles.retryLink}>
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

  return (
    <AppShell
      displayName={context.user.displayName}
      workspaces={context.workspaces}
      currentWorkspace={workspace}
      activeNav="members"
    >
      <div className={styles.content}>
        <header className={styles.header}>
          <h1 className={styles.title}>Members</h1>
          <p className={styles.role}>Your role: {workspace.role}</p>
        </header>

        <InviteMemberForm
          workspaceId={workspace.id}
          currentRole={workspace.role}
          action={inviteMemberAction}
        />
      </div>
    </AppShell>
  );
}
