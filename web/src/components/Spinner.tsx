import styles from "./Spinner.module.css";

export interface SpinnerProps {
  size?: "sm" | "md";
  label?: string;
}

export function Spinner({ size = "md", label = "Loading" }: SpinnerProps) {
  return (
    <span role="status" className={`${styles.spinner} ${styles[size]}`}>
      <span className={styles.circle} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
