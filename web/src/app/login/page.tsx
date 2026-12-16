import { loginAction } from "@/app/auth/actions";
import { sanitizeRedirectTarget } from "@/lib/server/safe-redirect";
import { LoginForm } from "./LoginForm";

interface LoginPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const next = sanitizeRedirectTarget(rawNext);

  return <LoginForm action={loginAction} next={next} />;
}
