import { pageTitle } from "@/lib/pageTitle";
import { ForgotPasswordForm } from "@/components/AuthRecovery";

export const generateMetadata = () => pageTitle("tabForgotPassword");

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
