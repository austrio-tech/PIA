import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";
import { SignupForm } from "@/components/AuthForms.tsx";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

export const generateMetadata = () => pageTitle("signup");

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  const t = (await getI18n()).t.auth;
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">{t.signupEyebrow}</div>
      <h1>{t.signupTitle}</h1>
      <p className="muted">{t.signupLead}</p>
      <div className="panel">
        <SignupForm />
      </div>
      <p className="switch">
        {t.already} <Link href="/login">{t.signIn}</Link>.
      </p>
    </div>
  );
}
