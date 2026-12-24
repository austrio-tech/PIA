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
import { useI18n } from "./LangProvider.tsx";

function Notice({ state }: { state: FormState }) {
  if (!state) return null;
  if (state.error) return <p className="notice error" role="alert">{state.error}</p>;
  if (state.ok) return <p className="notice ok" role="status">{state.ok}</p>;
  return null;
}

export function SignupForm() {
  const t = useI18n().t.auth;
  const [state, action, pending] = useActionState(signup, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="codename">{t.codename}</label>
        <input id="codename" name="codename" type="text" defaultValue={state?.values?.codename} required minLength={3} maxLength={24}
          placeholder={t.codenamePlaceholder} autoComplete="nickname" />
        <p className="hint">{t.codenameHint}</p>
      </div>
      <div className="field">
        <label htmlFor="email">{t.email}</label>
        <input id="email" name="email" type="email" defaultValue={state?.values?.email} required autoComplete="email" />
      </div>
      <div className="field">
        <label htmlFor="password">{t.password}</label>
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
        <p className="hint">{t.passwordHint}</p>
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? t.issuing : t.joinLink}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function LoginForm() {
  const t = useI18n().t.auth;
  const [state, action, pending] = useActionState(login, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="email">{t.email}</label>
        <input id="email" name="email" type="email" defaultValue={state?.values?.email} required autoComplete="email" />
      </div>
      <div className="field">
        <label htmlFor="password">{t.password}</label>
        <input id="password" name="password" type="password" required autoComplete="current-password" />
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? t.checking : t.signIn}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function PasswordForm() {
  const t = useI18n().t.auth;
  const [state, action, pending] = useActionState(changePassword, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="current">{t.currentPassword}</label>
        <input id="current" name="current" type="password" required autoComplete="current-password" />
      </div>
      <div className="field">
        <label htmlFor="next">{t.newPassword}</label>
        <input id="next" name="next" type="password" required minLength={8} autoComplete="new-password" />
      </div>
      <button className="btn btn-primary" disabled={pending}>{pending ? t.saving : t.changePassword}</button>
      <Notice state={state} />
    </form>
  );
}

export function ForgotForm() {
  const t = useI18n().t.auth;
  const [state, action, pending] = useActionState(requestPasswordReset, undefined);
  return (
    <form action={action}>
      <div className="field">
        <label htmlFor="email">{t.email}</label>
        <input id="email" name="email" type="email" defaultValue={state?.values?.email} required autoComplete="email" />
        <p className="hint">{t.forgotHint}</p>
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? t.sending : t.emailMeLink}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function ResetForm({ token }: { token: string }) {
  const t = useI18n().t.auth;
  const [state, action, pending] = useActionState(resetPasswordWithToken, undefined);
  return (
    <form action={action}>
      <input type="hidden" name="token" value={token} />
      <div className="field">
        <label htmlFor="password">{t.newPassword}</label>
        <input id="password" name="password" type="password" required minLength={8} autoComplete="new-password" />
        <p className="hint">{t.passwordHint}</p>
      </div>
      <div className="field">
        <label htmlFor="confirm">{t.newPasswordAgain}</label>
        <input id="confirm" name="confirm" type="password" required minLength={8} autoComplete="new-password" />
      </div>
      <button className="btn btn-primary" style={{ width: "100%" }} disabled={pending}>
        {pending ? t.saving : t.setPassword}
      </button>
      <Notice state={state} />
    </form>
  );
}

export function ResendVerification() {
  const t = useI18n().t.auth;
  const [state, action, pending] = useActionState(resendVerification, undefined);
  return (
    <form action={action} className="resend">
      <button className="btn btn-small" disabled={pending}>{pending ? t.sending : t.resend}</button>
      <Notice state={state} />
    </form>
  );
}

export { Notice };
