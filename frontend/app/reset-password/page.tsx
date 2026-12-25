import { pageTitle } from "@/lib/pageTitle";
import { ResetPasswordForm } from "@/components/AuthRecovery";

export const generateMetadata = () => pageTitle("tabResetPassword");

export default function ResetPasswordPage() {
  return <ResetPasswordForm />;
}
