// /agents: find an agent by their exact codename or agent ID (there is no list of everyone), and see who follows
// you and whom you follow. Other agents' lists are private (see lib/follows.ts).

import Link from "next/link";
import { requireUser } from "@/lib/auth.ts";
import { findAgent, followList, type AgentCard, type ListedAgent } from "@/lib/follows.ts";

export const metadata = { title: "Agents | PIA Agent Portal" };

const fmtDate = (d: string) => new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function AgentRow({ a, children }: { a: AgentCard; children?: React.ReactNode }) {
  return (
    <li className="agent-row">
      <Link href={`/agents/${a.agentId}`} className="agent-link">
        <b>{a.codename}</b>
        <span className="mono muted small">{a.agentId}</span>
      </Link>
      <span className="chip amb">{a.rank}</span>
      <span className="muted small">{a.points} pts</span>
      {children}
    </li>
  );
}

function FollowList({ title, empty, agents }: { title: string; empty: string; agents: ListedAgent[] }) {
  return (
    <div className="panel">
      <h3 style={{ marginBottom: 12 }}>
        {title} <span className="muted small">({agents.length})</span>
      </h3>
      {agents.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>{empty}</p>
      ) : (
        <ul className="agent-list">
          {agents.map((a) => (
            <AgentRow key={a.id} a={a}>
              <span className="muted small agent-when">
                {a.lastPromotion ? `promoted to ${a.lastPromotion.rank} ${fmtDate(a.lastPromotion.at)}` : `since ${fmtDate(a.since)}`}
              </span>
            </AgentRow>
          ))}
        </ul>
      )}
    </div>
  );
}

export default async function AgentsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const user = await requireUser();
  const query = ((await searchParams).q ?? "").trim().slice(0, 40);
  const [result, followers, following] = await Promise.all([
    query ? findAgent(user, query) : Promise.resolve(null),
    followList(user.id, "followers"),
    followList(user.id, "following"),
  ]);

  return (
    <div className="wrap agents">
      <div style={{ marginTop: 36 }}>
        <div className="eyebrow">Agents</div>
        <h1 style={{ fontSize: 36, marginTop: 8 }}>Find an agent</h1>
        <p className="muted" style={{ maxWidth: "40em" }}>
          The Agency keeps its roster secret. Search by an agent&apos;s <b>exact</b> codename or agent ID (like
          PIA-ABC23), then follow them: you&apos;ll get an email when they&apos;re promoted.
        </p>
      </div>

      <form className="agent-search" action="/agents" role="search">
        <input name="q" type="search" defaultValue={query} placeholder="Exact codename or agent ID" aria-label="Codename or agent ID" />
        <button className="btn btn-small btn-primary">Search</button>
      </form>

      {result && (
        <div className="panel search-result" role="status">
          {result.throttled ? (
            <p className="notice error" style={{ margin: 0 }}>Too many searches this hour. Try again later.</p>
          ) : result.agent ? (
            <ul className="agent-list">
              <AgentRow a={result.agent}>
                <Link className="btn btn-small" href={`/agents/${result.agent.agentId}`}>Open profile</Link>
              </AgentRow>
            </ul>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              No agent with that exact codename or agent ID. Check the spelling: it has to match in full.
            </p>
          )}
        </div>
      )}

      <div className="agent-columns">
        <FollowList title="Your followers" empty="Nobody follows you yet. Share your agent ID." agents={followers} />
        <FollowList title="You follow" empty="You don't follow anyone yet. Search for an agent above." agents={following} />
      </div>
      <p className="muted small">
        Only you can see these lists. Other agents see how many followers you have, never who they are.
      </p>
    </div>
  );
}
