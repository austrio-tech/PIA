import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";
import { emailConfigured } from "@/lib/email.ts";
import { LoginForm } from "@/components/AuthForms.tsx";

export const metadata = { title: "Sign in | PIA Agent Portal" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ email?: string }> }) {
  if (await getCurrentUser()) redirect("/dashboard");
  const { email } = await searchParams;
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">Agent sign-in</div>
      <h1>Welcome back, agent.</h1>
      <p className="muted">Your missions are where you left them.</p>
      {email === "confirmed" && <p className="notice ok" role="status">Email confirmed. Sign in to carry on.</p>}
      {email === "link-expired" && (
        <p className="notice error" role="alert">
          That confirmation link has expired or was already used. Sign in and send a new one from your dashboard.
        </p>
      )}
      <div className="panel">
        <LoginForm />
      </div>
      <p className="switch">
        New here? <Link href="/signup">Join the Agency</Link>.{" "}
        {emailConfigured() ? (
          <Link href="/forgot">Forgot your password?</Link>
        ) : (
          "Forgot your password? Ask your instructor to reset it."
        )}
      </p>
    </div>
  );
}
