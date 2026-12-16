import { signUpAction } from "@/app/auth/actions";
import { sanitizeRedirectTarget } from "@/lib/server/safe-redirect";
import { SignUpForm } from "./SignUpForm";

interface SignUpPageProps {
  searchParams: Promise<{ next?: string | string[] }>;
}

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  const params = await searchParams;
  const rawNext = Array.isArray(params.next) ? params.next[0] : params.next;
  const next = sanitizeRedirectTarget(rawNext);

  return <SignUpForm action={signUpAction} next={next} />;
}
