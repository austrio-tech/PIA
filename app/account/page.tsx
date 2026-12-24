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
import { badgeText } from "@/lib/i18n/index.ts";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

export const generateMetadata = () => pageTitle("account");

export default async function AccountPage() {
  const user = await requireUser();
  const messages = (await getI18n()).t;
  const t = messages.account;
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
      <div className="eyebrow">{t.eyebrow}</div>
      <h1><bdi>{user.codename}</bdi></h1>
      <p className="muted small">
        <bdi dir="ltr" className="mono">{user.agent_id} / {user.email}</bdi>
        {emailOn && (user.emailVerified ? ` ${t.confirmed}` : ` ${t.notConfirmed}`)}
      </p>
      <p className="small">
        <Link href={`/agents/${user.agent_id}`}>{t.profile}</Link> /{" "}
        <Link href="/agents">{t.follows}</Link>
      </p>
      {emailOn && !user.emailVerified && (
        <div className="panel" style={{ marginBottom: 20 }}>
          <h3 style={{ marginBottom: 8 }}>{t.confirmTitle}</h3>
          <p className="muted small" style={{ marginTop: 0 }}>
            {t.confirmText}
          </p>
          <ResendVerification />
        </div>
      )}

      <div className="panel">
        <h3 style={{ marginBottom: 6 }}>{t.badges}</h3>
        {badges.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>
            {t.noBadges}
          </p>
        ) : (
          badges.map((b) => {
            const svgId = `badge-${b.key}-${user.agent_id}`;
            return (
              <div key={b.key} className="badge-card">
                <AgentBadge badge={b} codename={user.codename} agentId={user.agent_id} id={svgId} size={260} />
                <div>
                  <div className="badge-name">{badgeText(messages, b).name}</div>
                  <p className="muted small">{badgeText(messages, b).description}</p>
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
            <h3>{t.promoTitle}</h3>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              {notify
                ? t.promoOn
                : t.promoOff}
              {!user.emailVerified && ` ${t.onlyConfirmed}`}
            </p>
          </div>
          <form action={setNotifyFollows}>
            <input type="hidden" name="value" value={String(!notify)} />
            <button className="btn">{notify ? t.turnOff : t.turnOn}</button>
          </form>
        </div>
      )}

      {emailOn && (
        <div className="panel settings-row">
          <div>
            <h3>{t.newTitle}</h3>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              {notifyMissions
                ? t.newOn
                : t.newOff}
              {!user.emailVerified && ` ${t.onlyConfirmed}`}
            </p>
          </div>
          <form action={setNotifyMissions}>
            <input type="hidden" name="value" value={String(!notifyMissions)} />
            <button className="btn">{notifyMissions ? t.turnOff : t.turnOn}</button>
          </form>
        </div>
      )}

      <div className="panel">
        <h3 style={{ marginBottom: 16 }}>{t.changePassword}</h3>
        <PasswordForm />
      </div>
    </div>
  );
}
