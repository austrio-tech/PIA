// /agents/PIA-XXXXX: an agent's profile. Rank, points, badges and follower count for every signed-in agent;
// the followers and following lists only for the agent themselves and the admin. No email addresses.

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth.ts";
import { followList, profileOf, type ListedAgent } from "@/lib/follows.ts";
import { badgesFor } from "@/lib/badges.ts";
import { followAgent, unfollowAgent } from "@/app/actions/follows.ts";
import { AgentBadge } from "@/components/AgentBadge.tsx";
import { badgeText, fmtDate, rankName, type Messages } from "@/lib/i18n/index.ts";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

export const generateMetadata = () => pageTitle("profile");

function Names({ title, agents, t }: { title: string; agents: ListedAgent[]; t: Messages }) {
  return (
    <div className="panel">
      <h3 style={{ marginBottom: 12 }}>
        {title} <span className="muted small">({agents.length})</span>
      </h3>
      {agents.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>{t.agents.nobody}</p>
      ) : (
        <ul className="agent-list">
          {agents.map((a) => (
            <li key={a.id} className="agent-row">
              <Link href={`/agents/${a.agentId}`} className="agent-link">
                <b><bdi>{a.codename}</bdi></b>
                <span className="mono muted small"><bdi>{a.agentId}</bdi></span>
              </Link>
              <span className="chip amb">{rankName(t, a.rank)}</span>
              <span className="muted small">{t.common.pts(a.points)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function AgentProfile({ params }: { params: Promise<{ agentId: string }> }) {
  const viewer = await requireUser();
  const { lang, t } = await getI18n();
  const profile = await profileOf(decodeURIComponent((await params).agentId), viewer);
  if (!profile) notFound();
  const own = profile.id === viewer.id;
  const [followers, following] = profile.canSeeLists
    ? await Promise.all([followList(profile.id, "followers"), followList(profile.id, "following")])
    : [null, null];
  const badges = badgesFor(profile);
  const { rank } = profile;

  return (
    <div className="wrap agents">
      <section className="dossier profile">
        <div>
          <div className="eyebrow">{t.agents.profile}{own && ` / ${t.agents.you}`}</div>
          <h1><bdi>{profile.codename}</bdi></h1>
          <div className="idline">
            <span>{t.common.agentNo} <b><bdi>{profile.agentId}</bdi></b></span>
            <span>{t.common.enlisted} <b>{fmtDate(lang, profile.enlisted)}</b></span>
            <span>{t.common.followers} <b>{profile.followers}</b></span>
          </div>
          {!own && (
            <form action={profile.viewerFollows ? unfollowAgent : followAgent} className="follow-form">
              <input type="hidden" name="agentId" value={profile.agentId} />
              <button className={`btn ${profile.viewerFollows ? "" : "btn-primary"}`}>
                {profile.viewerFollows ? t.agents.unfollow : t.agents.follow}
              </button>
              {!profile.viewerFollows && (
                <span className="muted small">{t.agents.followNote(profile.codename)}</span>
              )}
            </form>
          )}
        </div>
        <div className="rank">
          <div className="level">{t.common.clearance(rank.level)}</div>
          <div className="name">{rankName(t, rank.name)}</div>
          <div className="bar" aria-label={t.agents.points(rank.points)}>
            <span style={{ width: `${rank.pct}%` }} />
          </div>
          <div className="count">
            <b className="pts">{t.common.pts(rank.points)}</b> / {t.common.missionsDone(profile.done)}
          </div>
        </div>
      </section>

      {badges.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>{t.agents.badges}</h2></div>
          <div className="badge-row">
            {badges.map((b) => (
              <figure key={b.key} className="badge-fig">
                <AgentBadge badge={b} codename={profile.codename} agentId={profile.agentId} id={`p-${b.key}-${profile.agentId}`} size={220} />
                <figcaption>{badgeText(t, b).name}</figcaption>
              </figure>
            ))}
          </div>
          {own && <p className="muted small">{t.agents.badgesOwn} <Link href="/account">{t.agents.badgesLink}</Link></p>}
        </section>
      )}

      {followers && following && (
        <section className="section">
          <div className="section-head">
            <h2>{t.agents.lists}</h2>
            <span className="muted small">{own ? t.agents.seeOwn : t.agents.seeAdmin}</span>
          </div>
          <div className="agent-columns">
            <Names title={t.agents.followers} agents={followers} t={t} />
            <Names title={t.agents.following} agents={following} t={t} />
          </div>
        </section>
      )}
    </div>
  );
}
