import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";
import { emailConfigured } from "@/lib/email.ts";
import { ForgotForm } from "@/components/AuthForms.tsx";

export const metadata = { title: "Forgot password | PIA Agent Portal" };

export default async function ForgotPage() {
  if (await getCurrentUser()) redirect("/account");
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">Lost your keys?</div>
      <h1>Reset your password</h1>
      {emailConfigured() ? (
        <div className="panel">
          <ForgotForm />
        </div>
      ) : (
        <p className="muted">Password reset by email isn&apos;t set up yet. Ask your instructor to reset it for you.</p>
      )}
      <p className="switch">
        Remembered it? <Link href="/login">Sign in</Link>.
      </p>
    </div>
  );
}
