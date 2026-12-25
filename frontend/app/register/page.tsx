import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabRegister");

import { AuthForm } from "@/components/AuthForm";

export default function RegisterPage() {
  return <AuthForm mode="register" />;
}
