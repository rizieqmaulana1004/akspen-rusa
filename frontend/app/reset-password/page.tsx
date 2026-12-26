import { pageTitle } from "@/lib/pageTitle";
import { ResetPasswordForm } from "@/components/AuthRecovery";

export const generateMetadata = () => pageTitle("tabResetPassword");

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}

// force-dynamic: the client form reads useSearchParams inside a
// Suspense boundary. On a static page the server can only render
// the PageLoader fallback, so hydration mismatches the real form
// (React #418, 2026-12-26). Dynamic rendering lets SSR emit the
// actual content the client hydrates.
export const dynamic = "force-dynamic";
