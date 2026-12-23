"use client";

import { useEffect } from "react";
import {
  applyThemePreference,
  setThemePreference,
  useThemePreference,
} from "@/lib/theme-preference";
import type { ThemePreference } from "@/lib/theme-script";
import styles from "./ThemeToggle.module.css";

const OPTIONS: ReadonlyArray<{ value: ThemePreference; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function ThemeToggle() {
  const preference = useThemePreference();

  useEffect(() => {
    applyThemePreference(preference);
  }, [preference]);

  return (
    <div role="radiogroup" aria-label="Color theme" className={styles.group}>
      {OPTIONS.map((option) => {
        const checked = preference === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={checked}
            className={checked ? `${styles.option} ${styles.selected}` : styles.option}
            onClick={() => setThemePreference(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
