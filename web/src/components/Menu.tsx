"use client";

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import styles from "./Menu.module.css";

export interface MenuProps {
  label: ReactNode;
  ariaLabel?: string;
  align?: "left" | "right";
  children: ReactNode;
}

export function Menu({ label, ariaLabel, align = "left", children }: MenuProps) {
  const [open, setOpen] = useState(false);
  const focusTargetRef = useRef<"first" | "last" | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const menuId = useId();

  const getMenuItems = useCallback((): HTMLElement[] => {
    if (!menuRef.current) {
      return [];
    }
    return Array.from(
      menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])'),
    );
  }, []);

  const closeMenu = useCallback((returnFocus: boolean) => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setOpen(false);
    focusTargetRef.current = null;
    if (returnFocus) {
      buttonRef.current?.focus();
    }
  }, []);

  const scheduleClose = useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      setOpen(false);
      focusTargetRef.current = null;
    }, 0);
  }, []);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    const items = getMenuItems();
    if (focusTargetRef.current === "last") {
      items[items.length - 1]?.focus();
    } else if (focusTargetRef.current === "first") {
      items[0]?.focus();
    }
    focusTargetRef.current = null;
  }, [open, getMenuItems]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: globalThis.MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        closeMenu(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    return () => document.removeEventListener("mousedown", handlePointerDown);
  }, [open, closeMenu]);

  function handleTriggerClick() {
    if (open) {
      closeMenu(false);
    } else {
      focusTargetRef.current = "first";
      setOpen(true);
    }
  }

  function handleTriggerKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      focusTargetRef.current = "first";
      setOpen(true);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      focusTargetRef.current = "last";
      setOpen(true);
    }
  }

  function handleMenuKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const items = getMenuItems();
    const activeIndex = items.findIndex((item) => item === document.activeElement);

    if (event.key === "Escape") {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === "Tab") {
      closeMenu(false);
      return;
    }
    if (items.length === 0) {
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = activeIndex < 0 ? 0 : (activeIndex + 1) % items.length;
      items[next]?.focus();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      const prev = activeIndex <= 0 ? items.length - 1 : activeIndex - 1;
      items[prev]?.focus();
    } else if (event.key === "Home") {
      event.preventDefault();
      items[0]?.focus();
    } else if (event.key === "End") {
      event.preventDefault();
      items[items.length - 1]?.focus();
    } else if ((event.key === "Enter" || event.key === " ") && activeIndex >= 0) {
      const activeItem = items[activeIndex];
      if (activeItem && activeItem.tagName === "A") {
        event.preventDefault();
        activeItem.click();
        scheduleClose();
      }
    }
  }

  function handleMenuClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement | null;
    if (target?.closest('[role="menuitem"]')) {
      scheduleClose();
    }
  }

  const popoverClasses = [
    styles.popover,
    align === "right" ? styles.alignRight : styles.alignLeft,
  ].join(" ");

  return (
    <div ref={containerRef} className={styles.container}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={ariaLabel}
        onClick={handleTriggerClick}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className={styles.triggerLabel}>{label}</span>
        <span aria-hidden="true" className={styles.caret}>
          ▾
        </span>
      </button>

      {open ? (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          className={popoverClasses}
          onKeyDown={handleMenuKeyDown}
          onClick={handleMenuClick}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
