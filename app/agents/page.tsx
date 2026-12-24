// /agents: find an agent by their exact codename or agent ID (there is no list of everyone), and see who follows
// you and whom you follow. Other agents' lists are private (see lib/follows.ts).

import Link from "next/link";
import { requireUser } from "@/lib/auth.ts";
import { findAgent, followList, type AgentCard, type ListedAgent } from "@/lib/follows.ts";
import { fmtDate, rankName, type Lang, type Messages } from "@/lib/i18n/index.ts";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";
import { Rich } from "@/components/Markdown.tsx";

export const generateMetadata = () => pageTitle("agents");

function AgentRow({ a, t, children }: { a: AgentCard; t: Messages; children?: React.ReactNode }) {
  return (
    <li className="agent-row">
      <Link href={`/agents/${a.agentId}`} className="agent-link">
        <b><bdi>{a.codename}</bdi></b>
        <span className="mono muted small"><bdi>{a.agentId}</bdi></span>
      </Link>
      <span className="chip amb">{rankName(t, a.rank)}</span>
      <span className="muted small">{t.common.pts(a.points)}</span>
      {children}
    </li>
  );
}

function FollowList(props: { title: string; empty: string; agents: ListedAgent[]; lang: Lang; t: Messages }) {
  const { title, empty, agents, lang, t } = props;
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
            <AgentRow key={a.id} a={a} t={t}>
              <span className="muted small agent-when">
                {a.lastPromotion
                  ? t.agents.promotedTo(rankName(t, a.lastPromotion.rank), fmtDate(lang, a.lastPromotion.at))
                  : t.agents.since(fmtDate(lang, a.since))}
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
  const { lang, t } = await getI18n();
  const query = ((await searchParams).q ?? "").trim().slice(0, 40);
  const [result, followers, following] = await Promise.all([
    query ? findAgent(user, query) : Promise.resolve(null),
    followList(user.id, "followers"),
    followList(user.id, "following"),
  ]);

  return (
    <div className="wrap agents">
      <div style={{ marginTop: 36 }}>
        <div className="eyebrow">{t.agents.eyebrow}</div>
        <h1 style={{ fontSize: 36, marginTop: 8 }}>{t.agents.title}</h1>
        <p className="muted" style={{ maxWidth: "40em" }}>
          <Rich text={t.agents.lead} />
        </p>
      </div>

      <form className="agent-search" action="/agents" role="search">
        <input name="q" type="search" defaultValue={query} placeholder={t.agents.placeholder} aria-label={t.agents.searchLabel} />
        <button className="btn btn-small btn-primary">{t.agents.search}</button>
      </form>

      {result && (
        <div className="panel search-result" role="status">
          {result.throttled ? (
            <p className="notice error" style={{ margin: 0 }}>{t.agents.throttled}</p>
          ) : result.agent ? (
            <ul className="agent-list">
              <AgentRow a={result.agent} t={t}>
                <Link className="btn btn-small" href={`/agents/${result.agent.agentId}`}>{t.agents.open}</Link>
              </AgentRow>
            </ul>
          ) : (
            <p className="muted" style={{ margin: 0 }}>
              {t.agents.notFound}
            </p>
          )}
        </div>
      )}

      <div className="agent-columns">
        <FollowList title={t.agents.yourFollowers} empty={t.agents.noFollowers} agents={followers} lang={lang} t={t} />
        <FollowList title={t.agents.youFollow} empty={t.agents.noFollowing} agents={following} lang={lang} t={t} />
      </div>
      <p className="muted small">
        {t.agents.privacy}
      </p>
    </div>
  );
}
