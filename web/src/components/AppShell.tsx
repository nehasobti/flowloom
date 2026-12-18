import Link from "next/link";
import type { ReactNode } from "react";
import { logoutAction } from "@/app/auth/actions";
import type { WorkspaceItem } from "@/lib/workspace-types";
import { Menu } from "./Menu";
import menuStyles from "./Menu.module.css";
import { ThemeToggle } from "./ThemeToggle";
import styles from "./AppShell.module.css";

export type WorkspaceNavSection = "workflows" | "members";

export interface AppShellProps {
  displayName: string;
  workspaces: WorkspaceItem[];
  currentWorkspace?: WorkspaceItem;
  activeNav?: WorkspaceNavSection;
  fullBleed?: boolean;
  children: ReactNode;
}

export function AppShell({
  displayName,
  workspaces,
  currentWorkspace,
  activeNav,
  fullBleed = false,
  children,
}: AppShellProps) {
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

      <div className={styles.body}>
        {currentWorkspace ? (
          <aside className={styles.sidebar}>
            <nav aria-label="Workspace navigation" className={styles.nav}>
              <Link
                href={`/w/${currentWorkspace.slug}`}
                className={
                  activeNav === "workflows"
                    ? `${styles.navLink} ${styles.navLinkActive}`
                    : styles.navLink
                }
                aria-current={activeNav === "workflows" ? "page" : undefined}
              >
                Workflows
              </Link>
              <Link
                href={`/w/${currentWorkspace.slug}/members`}
                className={
                  activeNav === "members"
                    ? `${styles.navLink} ${styles.navLinkActive}`
                    : styles.navLink
                }
                aria-current={activeNav === "members" ? "page" : undefined}
              >
                Members
              </Link>
            </nav>
          </aside>
        ) : null}

        <main className={fullBleed ? styles.mainFullBleed : styles.main}>{children}</main>
      </div>
    </div>
  );
}
