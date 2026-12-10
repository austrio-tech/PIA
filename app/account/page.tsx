import { requireUser } from "@/lib/auth.ts";
import { emailConfigured } from "@/lib/email.ts";
import { PasswordForm, ResendVerification } from "@/components/AuthForms.tsx";

export const metadata = { title: "Account | PIA Agent Portal" };

export default async function AccountPage() {
  const user = await requireUser();
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">Account</div>
      <h1>{user.codename}</h1>
      <p className="muted mono small">
        {user.agent_id} / {user.email}
        {emailConfigured() && (user.emailVerified ? " (confirmed)" : " (not confirmed yet)")}
      </p>
      {emailConfigured() && !user.emailVerified && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <h3 style={{ marginBottom: 8 }}>Confirm your email</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            Click the link we emailed you. Then you can reset your password yourself if you forget it.
          </p>
          <ResendVerification />
        </div>
      )}
      <div className="panel">
        <h3 style={{ marginBottom: 16 }}>Change password</h3>
        <PasswordForm />
      </div>
    </div>
  );
}
