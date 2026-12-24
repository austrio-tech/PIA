"use client";

import { useActionState } from "react";
import { submitDebrief } from "@/app/actions/missions.ts";
import { Notice } from "./AuthForms.tsx";
import { useI18n } from "./LangProvider.tsx";

/**
 * Stays mounted after the mission is logged (done = true) so the success
 * message, including any promotion, is still on screen.
 */
export function DebriefForm({ slug, number, done }: { slug: string; number: string; done: boolean }) {
  const { t } = useI18n();
  const [state, action, pending] = useActionState(submitDebrief, undefined);
  if (done) return state?.ok ? <p className="notice ok" role="status" style={{ margin: 0 }}>{state.ok}</p> : null;
  return (
    <form action={action} className="debrief">
      <input type="hidden" name="slug" value={slug} />
      <label htmlFor={`code-${slug}`} className="sr-only">
        {t.dash.codeLabel(number)}
      </label>
      <input id={`code-${slug}`} name="code" type="text" placeholder="XXXX-XXXX" defaultValue={state?.values?.code}
        maxLength={12} autoComplete="off" spellCheck={false} required />
      <button className="btn" disabled={pending}>{pending ? t.dash.checking : t.dash.submit}</button>
      <Notice state={state} />
    </form>
  );
}
