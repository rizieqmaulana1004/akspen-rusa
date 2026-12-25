import { pageTitle } from "@/lib/pageTitle";

export const generateMetadata = () => pageTitle("tabLogin");

import { AuthForm } from "@/components/AuthForm";

export default function LoginPage() {
  return <AuthForm mode="login" />;
}
