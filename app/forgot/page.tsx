import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";
import { emailConfigured } from "@/lib/email.ts";
import { ForgotForm } from "@/components/AuthForms.tsx";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

export const generateMetadata = () => pageTitle("forgot");

export default async function ForgotPage() {
  if (await getCurrentUser()) redirect("/account");
  const t = (await getI18n()).t.auth;
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">{t.forgotEyebrow}</div>
      <h1>{t.forgotTitle}</h1>
      {emailConfigured() ? (
        <div className="panel">
          <ForgotForm />
        </div>
      ) : (
        <p className="muted">{t.forgotOff}</p>
      )}
      <p className="switch">
        {t.remembered} <Link href="/login">{t.signIn}</Link>.
      </p>
    </div>
  );
}
