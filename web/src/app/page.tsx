import Link from "next/link";
import styles from "./page.module.css";

export default function HomePage() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Flowloom</h1>
      <Link href="/design-system">Design System</Link>
    </main>
  );
}
