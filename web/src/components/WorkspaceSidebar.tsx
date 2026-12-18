"use client";

import Link from "next/link";
import { useCallback, useSyncExternalStore } from "react";
import type { WorkspaceNavSection } from "./AppShell";
import styles from "./AppShell.module.css";

export const SIDEBAR_STORAGE_KEY = "flowloom-sidebar-collapsed";
const SIDEBAR_CHANGE_EVENT = "flowloom:sidebar-change";

function subscribeSidebar(onStoreChange: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_STORAGE_KEY) {
      onStoreChange();
    }
  };
  window.addEventListener("storage", handleStorage);
  window.addEventListener(SIDEBAR_CHANGE_EVENT, onStoreChange);
  return () => {
    window.removeEventListener("storage", handleStorage);
    window.removeEventListener(SIDEBAR_CHANGE_EVENT, onStoreChange);
  };
}

function readStoredCollapsed(): boolean | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (raw === "true") {
      return true;
    }
    if (raw === "false") {
      return false;
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredCollapsed(collapsed: boolean): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? "true" : "false");
    window.dispatchEvent(new Event(SIDEBAR_CHANGE_EVENT));
  } catch {
    // Ignore storage errors in restricted environments.
  }
}

export interface WorkspaceSidebarProps {
  workspaceSlug: string;
  activeNav?: WorkspaceNavSection;
  defaultCollapsed?: boolean;
}

export function WorkspaceSidebar({
  workspaceSlug,
  activeNav,
  defaultCollapsed = false,
}: WorkspaceSidebarProps) {
  const storedCollapsed = useSyncExternalStore(subscribeSidebar, readStoredCollapsed, () => null);
  const collapsed = storedCollapsed ?? defaultCollapsed;

  const toggleCollapsed = useCallback(() => {
    writeStoredCollapsed(!collapsed);
  }, [collapsed]);

  return (
    <aside
      className={collapsed ? `${styles.sidebar} ${styles.sidebarCollapsed}` : styles.sidebar}
      data-collapsed={collapsed ? "true" : "false"}
    >
      <nav aria-label="Workspace navigation" className={styles.nav}>
        <Link
          href={`/w/${workspaceSlug}`}
          className={
            activeNav === "workflows" ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink
          }
          aria-current={activeNav === "workflows" ? "page" : undefined}
          title={collapsed ? "Workflows" : undefined}
          aria-label={collapsed ? "Workflows" : undefined}
        >
          <svg
            className={styles.navIcon}
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <rect x="2.5" y="3" width="5.5" height="5" rx="1.2" />
            <rect x="12" y="12" width="5.5" height="5" rx="1.2" />
            <path d="M8 5.5h3a2 2 0 0 1 2 2V12" strokeLinecap="round" />
          </svg>
          {!collapsed ? <span className={styles.navLabel}>Workflows</span> : null}
        </Link>

        <Link
          href={`/w/${workspaceSlug}/members`}
          className={
            activeNav === "members" ? `${styles.navLink} ${styles.navLinkActive}` : styles.navLink
          }
          aria-current={activeNav === "members" ? "page" : undefined}
          title={collapsed ? "Members" : undefined}
          aria-label={collapsed ? "Members" : undefined}
        >
          <svg
            className={styles.navIcon}
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <circle cx="7.5" cy="6.5" r="2.75" />
            <path d="M2.5 16c0-2.6 2.2-4.5 5-4.5s5 1.9 5 4.5" strokeLinecap="round" />
            <circle cx="14" cy="7.5" r="2" />
            <path d="M13.5 12c2.1.2 3.8 1.6 3.8 4" strokeLinecap="round" />
          </svg>
          {!collapsed ? <span className={styles.navLabel}>Members</span> : null}
        </Link>
      </nav>

      <button
        type="button"
        className={styles.collapseToggle}
        onClick={toggleCollapsed}
        aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
        title={collapsed ? "Expand navigation" : "Collapse navigation"}
        aria-expanded={!collapsed}
      >
        <svg
          className={styles.navIcon}
          viewBox="0 0 20 20"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          aria-hidden="true"
        >
          {collapsed ? (
            <path d="M8 5l5 5-5 5" strokeLinecap="round" strokeLinejoin="round" />
          ) : (
            <path d="M12 5l-5 5 5 5" strokeLinecap="round" strokeLinejoin="round" />
          )}
        </svg>
        {!collapsed ? <span className={styles.navLabel}>Collapse</span> : null}
      </button>
    </aside>
  );
}
