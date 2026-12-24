import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";
import { emailConfigured } from "@/lib/email.ts";
import { LoginForm } from "@/components/AuthForms.tsx";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

export const generateMetadata = () => pageTitle("login");

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const t = (await getI18n()).t.auth;
  const { email } = await searchParams;
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">{t.loginEyebrow}</div>
      <h1>{t.loginTitle}</h1>
      <p className="muted">{t.loginLead}</p>
      {email === "confirmed" && <p className="notice ok" role="status">{t.confirmedSignIn}</p>}
      {email === "link-expired" && (
        <p className="notice error" role="alert">
          {t.linkExpiredSignIn}
        </p>
      )}
      <div className="panel">
        <LoginForm />
      </div>
      <p className="switch">
        {t.newHere} <Link href="/signup">{t.joinLink}</Link>.{" "}
        {emailConfigured() ? (
          <Link href="/forgot">{t.forgotLink}</Link>
        ) : (
          t.forgotAsk
        )}
      </p>
    </div>
  );
}
