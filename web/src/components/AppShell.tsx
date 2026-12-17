import Link from "next/link";
import type { ReactNode } from "react";
import { logoutAction } from "@/app/auth/actions";
import type { WorkspaceItem } from "@/lib/workspace-types";
import { Menu } from "./Menu";
import menuStyles from "./Menu.module.css";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./AppShell.module.css";

export interface AppShellProps {
  displayName: string;
  workspaces: WorkspaceItem[];
  currentWorkspace?: WorkspaceItem;
  children: ReactNode;
}

export function AppShell({ displayName, workspaces, currentWorkspace, children }: AppShellProps) {
  const switcherLabel = currentWorkspace ? currentWorkspace.name : "Workspaces";

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.left}>
          <Link href="/" className={styles.brand}>
            Flowloom
          </Link>

          <Menu label={switcherLabel} ariaLabel="Switch workspace" align="left">
            {workspaces.map((workspace) => {
              const isCurrent = currentWorkspace?.id === workspace.id;
              return (
                <Link
                  key={workspace.id}
                  href={`/w/${workspace.slug}`}
                  role="menuitem"
                  tabIndex={-1}
                  className={menuStyles.item}
                  aria-current={isCurrent ? "page" : undefined}
                >
                  <span>{workspace.name}</span>
                  {isCurrent ? <span className={styles.currentBadge}>Current</span> : null}
                </Link>
              );
            })}
            {workspaces.length > 0 ? <div role="separator" className={menuStyles.divider} /> : null}
            <Link href="/workspaces/new" role="menuitem" tabIndex={-1} className={menuStyles.item}>
              Create workspace
            </Link>
          </Menu>
        </div>

        <div className={styles.right}>
          <Menu label={displayName} ariaLabel="User menu" align="right">
            <div className={menuStyles.section}>
              <span className={menuStyles.sectionLabel}>Theme</span>
              <ThemeToggle />
            </div>
            <div role="separator" className={menuStyles.divider} />
            <form action={logoutAction}>
              <button type="submit" role="menuitem" tabIndex={-1} className={menuStyles.item}>
                Log out
              </button>
            </form>
          </Menu>
        </div>
      </header>

      <main className={styles.main}>{children}</main>
    </div>
  );
}
