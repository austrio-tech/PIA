// /agents/PIA-XXXXX: an agent's profile. Rank, points, badges and follower count for every signed-in agent;
// the followers and following lists only for the agent themselves and the admin. No email addresses.

import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth.ts";
import { followList, profileOf, type ListedAgent } from "@/lib/follows.ts";
import { badgesFor } from "@/lib/badges.ts";
import { followAgent, unfollowAgent } from "@/app/actions/follows.ts";
import { AgentBadge } from "@/components/AgentBadge.tsx";

export const metadata = { title: "Agent profile | PIA Agent Portal" };

const fmtDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function Names({ title, agents }: { title: string; agents: ListedAgent[] }) {
  return (
    <div className="panel">
      <h3 style={{ marginBottom: 12 }}>
        {title} <span className="muted small">({agents.length})</span>
      </h3>
      {agents.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>Nobody yet.</p>
      ) : (
        <ul className="agent-list">
          {agents.map((a) => (
            <li key={a.id} className="agent-row">
              <Link href={`/agents/${a.agentId}`} className="agent-link">
                <b>{a.codename}</b>
                <span className="mono muted small">{a.agentId}</span>
              </Link>
              <span className="chip amb">{a.rank}</span>
              <span className="muted small">{a.points} pts</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function AgentProfile({ params }: { params: Promise<{ agentId: string }> }) {
  const viewer = await requireUser();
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
          <div className="eyebrow">Agent profile{own && " / you"}</div>
          <h1>{profile.codename}</h1>
          <div className="idline">
            <span>AGENT NO. <b>{profile.agentId}</b></span>
            <span>ENLISTED <b>{fmtDate(profile.enlisted)}</b></span>
            <span>FOLLOWERS <b>{profile.followers}</b></span>
          </div>
          {!own && (
            <form action={profile.viewerFollows ? unfollowAgent : followAgent} className="follow-form">
              <input type="hidden" name="agentId" value={profile.agentId} />
              <button className={`btn ${profile.viewerFollows ? "" : "btn-primary"}`}>
                {profile.viewerFollows ? "Following: unfollow" : "Follow"}
              </button>
              {!profile.viewerFollows && (
                <span className="muted small">You&apos;ll get an email when {profile.codename} is promoted.</span>
              )}
            </form>
          )}
        </div>
        <div className="rank">
          <div className="level">Clearance level {rank.level}</div>
          <div className="name">{rank.name}</div>
          <div className="bar" aria-label={`${rank.points} points`}>
            <span style={{ width: `${rank.pct}%` }} />
          </div>
          <div className="count">
            <b className="pts">{rank.points} pts</b> / {profile.done} mission{profile.done === 1 ? "" : "s"} done
          </div>
        </div>
      </section>

      {badges.length > 0 && (
        <section className="section">
          <div className="section-head"><h2>Badges</h2></div>
          <div className="badge-row">
            {badges.map((b) => (
              <figure key={b.key} className="badge-fig">
                <AgentBadge badge={b} codename={profile.codename} agentId={profile.agentId} id={`p-${b.key}-${profile.agentId}`} size={220} />
                <figcaption>{b.name}</figcaption>
              </figure>
            ))}
          </div>
          {own && <p className="muted small">Download your badges on the <Link href="/account">Account</Link> page.</p>}
        </section>
      )}

      {followers && following && (
        <section className="section">
          <div className="section-head">
            <h2>Followers and following</h2>
            <span className="muted small">{own ? "Only you" : "Only this agent and you (admin)"} can see these.</span>
          </div>
          <div className="agent-columns">
            <Names title="Followers" agents={followers} />
            <Names title="Following" agents={following} />
          </div>
        </section>
      )}
    </div>
  );
}
