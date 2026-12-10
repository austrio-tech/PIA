import Link from "next/link";
import type { Metadata } from "next";
import { peekToken } from "@/lib/accountEmail.ts";
import { ResetForm } from "@/components/AuthForms.tsx";

// The token is in the address: don't send it to other sites as a referrer.
export const metadata: Metadata = { title: "Choose a new password | PIA Agent Portal", referrer: "no-referrer" };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token = "" } = await searchParams;
  const owner = await peekToken(token, "reset");
  return (
    <div className="wrap narrow auth">
      <div className="eyebrow">Password reset</div>
      {owner ? (
        <>
          <h1>New password for {owner.codename}</h1>
          <p className="muted">You&apos;ll be signed out everywhere else, and signed in here.</p>
          <div className="panel">
            <ResetForm token={token} />
          </div>
        </>
      ) : (
        <>
          <h1>This link has expired</h1>
          <p className="muted">
            Reset links work for 1 hour and only once, and only the newest link works.
          </p>
          <p className="switch">
            <Link href="/forgot">Ask for a new link</Link> or <Link href="/login">sign in</Link>.
          </p>
        </>
      )}
    </div>
  );
}
