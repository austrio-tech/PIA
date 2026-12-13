import Link from "next/link";
import { requireUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import { emailConfigured } from "@/lib/email.ts";
import { badgesFor } from "@/lib/badges.ts";
import { setNotifyFollows } from "@/app/actions/follows.ts";
import { setNotifyMissions } from "@/app/actions/missions.ts";
import { PasswordForm, ResendVerification } from "@/components/AuthForms.tsx";
import { AgentBadge } from "@/components/AgentBadge.tsx";
import { BadgeDownload } from "@/components/BadgeDownload.tsx";

export const metadata = { title: "Account | PIA Agent Portal" };

export default async function AccountPage() {
  const user = await requireUser();
  const [settings] = await q<{ notify_follows: boolean; notify_missions: boolean }>(
    "select notify_follows, notify_missions from users where id = $1",
    [user.id],
  );
  const notify = settings?.notify_follows ?? true;
  const notifyMissions = settings?.notify_missions ?? true;
  const badges = badgesFor(user);
  const emailOn = emailConfigured();
  return (
    <div className="wrap narrow auth account">
      <div className="eyebrow">Account</div>
      <h1>{user.codename}</h1>
      <p className="muted mono small">
        {user.agent_id} / {user.email}
        {emailOn && (user.emailVerified ? " (confirmed)" : " (not confirmed yet)")}
      </p>
      <p className="small">
        <Link href={`/agents/${user.agent_id}`}>Your agent profile</Link> /{" "}
        <Link href="/agents">Followers and following</Link>
      </p>
      {emailOn && !user.emailVerified && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <h3 style={{ marginBottom: 8 }}>Confirm your email</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            Click the link we emailed you. Then you can reset your password yourself if you forget it.
          </p>
          <ResendVerification />
        </div>
      )}

      <div className="panel">
        <h3 style={{ marginBottom: 6 }}>Badges</h3>
        {badges.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>
            No badges yet. Badges for progress are coming: keep logging missions.
          </p>
        ) : (
          badges.map((b) => {
            const svgId = `badge-${b.key}-${user.agent_id}`;
            return (
              <div key={b.key} className="badge-card">
                <AgentBadge badge={b} codename={user.codename} agentId={user.agent_id} id={svgId} size={260} />
                <div>
                  <div className="badge-name">{b.name}</div>
                  <p className="muted small">{b.description}</p>
                  <BadgeDownload svgId={svgId} fileName={`PIA-${b.key}-badge-${user.agent_id}`} />
                </div>
              </div>
            );
          })
        )}
      </div>

      {emailOn && (
        <div className="panel settings-row">
          <div>
            <h3>Promotion emails</h3>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              {notify
                ? "On: we email you when an agent you follow is promoted."
                : "Off: no emails about agents you follow."}
              {!user.emailVerified && " They only go to a confirmed email."}
            </p>
          </div>
          <form action={setNotifyFollows}>
            <input type="hidden" name="value" value={String(!notify)} />
            <button className="btn">{notify ? "Turn off" : "Turn on"}</button>
          </form>
        </div>
      )}

      {emailOn && (
        <div className="panel settings-row">
          <div>
            <h3>New mission emails</h3>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              {notifyMissions
                ? "On: when new missions open while you're away, and one of them is ready for you, we send one email " +
                  "with their names and levels. If you've already seen them here, you get nothing."
                : "Off: no emails about new missions. New ones still get a NEW tag on your dashboard."}
              {!user.emailVerified && " They only go to a confirmed email."}
            </p>
          </div>
          <form action={setNotifyMissions}>
            <input type="hidden" name="value" value={String(!notifyMissions)} />
            <button className="btn">{notifyMissions ? "Turn off" : "Turn on"}</button>
          </form>
        </div>
      )}

      <div className="panel">
        <h3 style={{ marginBottom: 16 }}>Change password</h3>
        <PasswordForm />
      </div>
    </div>
  );
}
