import Link from "next/link";
import type { Metadata } from "next";
import { peekToken } from "@/lib/accountEmail.ts";
import { ResetForm } from "@/components/AuthForms.tsx";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

// The token is in the address: don't send it to other sites as a referrer.
export const generateMetadata = async (): Promise<Metadata> => ({ ...(await pageTitle("reset")), referrer: "no-referrer" });

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const owner = await peekToken(token, "reset");
  const t = (await getI18n()).t.auth;
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">{t.resetEyebrow}</div>
      {owner ? (
        <>
          <h1>{t.resetTitle} <bdi>{owner.codename}</bdi></h1>
          <p className="muted">{t.resetLead}</p>
          <div className="panel">
            <ResetForm token={token} />
          </div>
        </>
      ) : (
        <>
          <h1>{t.expiredTitle}</h1>
          <p className="muted">
            {t.expiredLead}
          </p>
          <p className="switch">
            <Link href="/forgot">{t.askNewLink}</Link> {t.or} <Link href="/login">{t.signInLower}</Link>.
          </p>
        </>
      )}
    </div>
  );
}
