import { Button } from "@/components/Button";
import { Spinner } from "@/components/Spinner";
import { TextField } from "@/components/TextField";
import { ThemeToggle } from "@/components/ThemeToggle";
import styles from "./page.module.css";

const COLOR_TOKENS: ReadonlyArray<string> = [
  "--color-bg",
  "--color-bg-subtle",
  "--color-surface",
  "--color-surface-hover",
  "--color-border",
  "--color-border-strong",
  "--color-text",
  "--color-text-muted",
  "--color-accent",
  "--color-accent-hover",
  "--color-accent-contrast",
  "--color-danger",
  "--color-danger-hover",
  "--color-danger-contrast",
  "--color-success",
  "--color-warning",
  "--color-focus-ring",
];

export default function DesignSystemPage() {
  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1 className={styles.title}>Flowloom Design System</h1>
        <ThemeToggle />
      </header>

      <section className={styles.section} aria-labelledby="colors-heading">
        <h2 id="colors-heading" className={styles.sectionTitle}>
          Color Tokens
        </h2>
        <div className={styles.swatchGrid}>
          {COLOR_TOKENS.map((token) => (
            <div key={token} className={styles.swatchCard}>
              <div className={styles.swatchPreview} style={{ backgroundColor: `var(${token})` }} />
              <span className={styles.swatchLabel}>{token}</span>
            </div>
          ))}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="buttons-heading">
        <h2 id="buttons-heading" className={styles.sectionTitle}>
          Button
        </h2>
        <div className={styles.row}>
          <Button variant="primary">Primary</Button>
          <Button variant="secondary">Secondary</Button>
          <Button variant="ghost">Ghost</Button>
          <Button variant="danger">Danger</Button>
        </div>
        <div className={styles.row}>
          <Button variant="primary" size="sm">
            Small primary
          </Button>
          <Button variant="secondary" size="sm">
            Small secondary
          </Button>
          <Button variant="primary" disabled>
            Disabled
          </Button>
          <Button variant="primary" loading>
            Loading
          </Button>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="fields-heading">
        <h2 id="fields-heading" className={styles.sectionTitle}>
          TextField
        </h2>
        <div className={styles.fieldGrid}>
          <TextField label="Default" placeholder="Enter value" />
          <TextField label="With hint" hint="Helper description" placeholder="Enter value" />
          <TextField
            label="With error"
            error="This field is required"
            defaultValue=""
            placeholder="Enter value"
          />
          <TextField label="Disabled" disabled defaultValue="Read-only value" />
        </div>
      </section>

      <section className={styles.section} aria-labelledby="spinner-heading">
        <h2 id="spinner-heading" className={styles.sectionTitle}>
          Spinner
        </h2>
        <div className={styles.row}>
          <Spinner size="sm" label="Small loading indicator" />
          <Spinner size="md" label="Medium loading indicator" />
        </div>
      </section>
    </main>
  );
}
