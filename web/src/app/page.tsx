import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { logoutAction } from "@/app/auth/actions";
import { Button } from "@/components/Button";
import { getMe, type BackendResult, type UserProfile } from "@/lib/server/backend";
import { ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE } from "@/lib/server/session-cookies";
import styles from "./page.module.css";

export default async function HomePage() {
  const cookieStore = await cookies();
  const accessToken = cookieStore.get(ACCESS_TOKEN_COOKIE)?.value;
  const refreshToken = cookieStore.get(REFRESH_TOKEN_COOKIE)?.value;

  if (!accessToken && !refreshToken) {
    redirect("/login");
  }

  const me: BackendResult<UserProfile> = accessToken
    ? await getMe(accessToken)
    : { kind: "unavailable" };

  if (me.kind === "unauthorized") {
    redirect("/auth/clear-session");
  }

  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Flowloom</h1>
      {me.kind === "ok" ? (
        <p className={styles.status}>Signed in as {me.data.displayName}</p>
      ) : (
        <div className={styles.unavailable}>
          <p role="alert" className={styles.error}>
            Flowloom is unavailable. Try again in a moment.
          </p>
          <Link href="/" className={styles.retryLink}>
            Retry
          </Link>
        </div>
      )}
      <form action={logoutAction}>
        <Button type="submit" variant="secondary">
          Log out
        </Button>
      </form>
    </main>
  );
}
