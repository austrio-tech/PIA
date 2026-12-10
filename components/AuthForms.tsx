"use client";

import { useActionState } from "react";
import {
  changePassword,
  login,
  requestPasswordReset,
  resendVerification,
  resetPasswordWithToken,
  signup,
  type FormState,
} from "@/app/actions/auth.ts";

function Notice({ state }: { state: FormState }) {
  if (!state) return null;
  if (state.error) return <p className="notice error" role="alert">{state.error}</p>;
  if (state.ok) return <p className="notice ok" role="status">{state.ok}</p>;
  return null;
}

export function SignupForm() {
  const [state, action, pending] = useActionState(signup, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="codename">Codename</label>
        <input id="codename" name="codename" type="text" defaultValue={state?.values?.codename} required minLength={3} maxLength={24}
          placeholder="e.g. Night Owl" autoComplete="nickname" />
        <p className="hint">What the Agency calls you. 3-24 letters, digits, spaces, - or _.</p>
      </div>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" defaultValue={state?.values?.email} required autoComplete="email" />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
        <p className="hint">At least 8 characters.</p>
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? "Issuing your badge..." : "Join the Agency"}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function LoginForm() {
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" defaultValue={state?.values?.email} required autoComplete="email" />
      </div>
      <div className="field">
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" />
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? "Checking clearance..." : "Sign in"}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState(changePassword, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="current">Current password</label>
        <input id="current" name="current" type="password" required autoComplete="current-password" />
      </div>
      <div className="field">
        <label htmlFor="next">New password</label>
        <input id="next" name="next" type="password" required minLength={8} autoComplete="new-password" />
      </div>
      <button className="btn btn-primary" disabled={pending}>{pending ? "Saving..." : "Change password"}</button>
      <Notice state={state} />
    </form>
  );
}

export function ForgotForm() {
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" defaultValue={state?.values?.email} required autoComplete="email" />
        <p className="hint">The one you signed up with. We&apos;ll email you a link to choose a new password.</p>
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? "Sending..." : "Email me a reset link"}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const [state, action, pending] = useActionState(resetPasswordWithToken, undefined);
  return (
    <form action={action}>
      <input type="hidden" name="token" value={token} />
      <div className="field">
        <label htmlFor="password">New password</label>
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
        <p className="hint">At least 8 characters.</p>
      </div>
      <div className="field">
        <label htmlFor="confirm">New password, again</label>
        <input id="confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? "Saving..." : "Set new password"}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function ResendVerification({ label = "Send the link again" }: { label?: string }) {
  const [state, action, pending] = useActionState(resendVerification, undefined);
  return (
    <form action={action} className="resend">
      <button className="btn btn-small" disabled={pending}>{pending ? "Sending..." : label}</button>
      <Notice state={state} />
    </form>
  );
}

export { Notice };
