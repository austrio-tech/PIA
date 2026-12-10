import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth.ts";
import { SignupForm } from "@/components/AuthForms.tsx";

export const metadata = { title: "Join | PIA Agent Portal" };

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">Recruitment</div>
      <h1>Join the Agency.</h1>
      <p className="muted">Free. You get an agent number, your first mission, and a rank to climb.</p>
      <div className="panel">
        <SignupForm />
      </div>
      <p className="switch">
        Already an agent? <Link href="/login">Sign in</Link>.
      </p>
    </div>
  );
}
