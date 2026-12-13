// Following other agents. Privacy rules (the instructor's):
// - there is no list of agents: search finds one agent by their exact codename or agent ID, and nothing else;
// - an agent's follower count is shown to every signed-in agent;
// - who follows an agent, and whom they follow, only that agent (and the admin) can see;
// - email addresses are never shown on these pages.

import { q } from "./db.ts";
import { adminEmails, recentAttempts, recordAttempt, type User } from "./auth.ts";
import { emailConfigured } from "./email.ts";
import { pointsOf, rankFor, type Rank } from "./progress.ts";
import { pointsSql } from "./difficulty.ts";

const SEARCHES_PER_HOUR = 40;

export type AgentCard = { id: number; codename: string; agentId: string; points: number; rank: string };

const AGENT_ID_RE = /^PIA-?([A-Z0-9]{5})$/;

/** "pia-abcde", "PIA ABCDE", "piaabcde" -> "PIA-ABCDE"; null if it isn't shaped like an agent ID. */
export function normalizeAgentId(text: string): string | null {
  const m = text.trim().toUpperCase().replace(/\s+/g, "-").match(AGENT_ID_RE);
  return m ? `PIA-${m[1]}` : null;
}

// The agent's points, worked out in SQL from their completions and each lesson's level.
const POINTS = `(select coalesce(sum(${pointsSql("l")}), 0)::int from completions c join lessons l on l.id = c.lesson_id where c.user_id = u.id)`;

function card(r: { id: number; codename: string; agent_id: string; points: number }): AgentCard {
  return { id: r.id, codename: r.codename, agentId: r.agent_id, points: r.points, rank: rankFor(r.points).name };
}

export type SearchResult = { agent: AgentCard | null; throttled: boolean };

/** One agent by exact codename (any case) or agent ID. Throttled, so nobody can guess their way through names. */
export async function findAgent(viewer: User, query: string): Promise<SearchResult> {
  const text = query.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!text) return { agent: null, throttled: false };
  if (!viewer.isAdmin) {
    if ((await recentAttempts("agent-search", String(viewer.id), 60)) >= SEARCHES_PER_HOUR)
      return { agent: null, throttled: true };
    await recordAttempt("agent-search", String(viewer.id));
  }
  const rows = await q<{ id: number; codename: string; agent_id: string; points: number }>(
    `select u.id, u.codename, u.agent_id, ${POINTS} as points from users u
      where u.agent_id = $1 or lower(u.codename) = lower($2) limit 1`,
    [normalizeAgentId(text) ?? "", text],
  );
  return { agent: rows[0] ? card(rows[0]) : null, throttled: false };
}

export async function follow(followerId: number, followeeId: number): Promise<void> {
  if (followerId === followeeId) return;
  await q("insert into follows (follower_id, followee_id) values ($1, $2) on conflict do nothing", [followerId, followeeId]);
}

export async function unfollow(followerId: number, followeeId: number): Promise<void> {
  await q("delete from follows where follower_id = $1 and followee_id = $2", [followerId, followeeId]);
}

export async function followerCount(userId: number): Promise<number> {
  const rows = await q<{ n: number }>("select count(*)::int as n from follows where followee_id = $1", [userId]);
  return rows[0]?.n ?? 0;
}

export type ListedAgent = AgentCard & { since: string; lastPromotion: { rank: string; at: string } | null };

/** Who follows this agent ("followers") or whom they follow ("following"), newest first, with each one's rank. */
export async function followList(userId: number, which: "followers" | "following"): Promise<ListedAgent[]> {
  const [mine, other] = which === "followers" ? ["followee_id", "follower_id"] : ["follower_id", "followee_id"];
  const rows = await q<{
    id: number; codename: string; agent_id: string; points: number; since: string;
    promo_rank: string | null; promo_at: string | null;
  }>(
    `select u.id, u.codename, u.agent_id, ${POINTS} as points, f.created_at as since,
            p.rank as promo_rank, p.created_at as promo_at
       from follows f
       join users u on u.id = f.${other}
       left join lateral (
         select r.rank, r.created_at from rank_ups r where r.user_id = u.id order by r.created_at desc limit 1
       ) p on true
      where f.${mine} = $1
      order by f.created_at desc
      limit 500`,
    [userId],
  );
  return rows.map((r) => ({
    ...card(r),
    since: r.since,
    lastPromotion: r.promo_rank && r.promo_at ? { rank: r.promo_rank, at: r.promo_at } : null,
  }));
}

export type Profile = {
  id: number;
  codename: string;
  agentId: string;
  enlisted: string;
  rank: Rank;
  done: number;
  followers: number;
  isAdmin: boolean; // the profile owner is an admin (for the badge)
  viewerFollows: boolean;
  canSeeLists: boolean; // the viewer is this agent, or the admin
};

export async function profileOf(agentId: string, viewer: User): Promise<Profile | null> {
  const id = normalizeAgentId(agentId);
  if (!id) return null;
  const rows = await q<{
    id: number; codename: string; agent_id: string; email: string; created_at: string; verified: boolean;
    done: number; followers: number; viewer_follows: boolean;
  }>(
    `select u.id, u.codename, u.agent_id, u.email, u.created_at, (u.email_verified_at is not null) as verified,
            (select count(*)::int from completions c where c.user_id = u.id) as done,
            (select count(*)::int from follows f where f.followee_id = u.id) as followers,
            exists (select 1 from follows f where f.followee_id = u.id and f.follower_id = $2) as viewer_follows
       from users u where u.agent_id = $1`,
    [id, viewer.id],
  );
  const r = rows[0];
  if (!r) return null;
  return {
    id: r.id,
    codename: r.codename,
    agentId: r.agent_id,
    enlisted: r.created_at,
    rank: rankFor(await pointsOf(r.id)),
    done: r.done,
    followers: r.followers,
    // Same rule as the Admin page: a listed address counts once it's confirmed (when email is set up).
    isAdmin: adminEmails().includes(r.email) && (r.verified || !emailConfigured()),
    viewerFollows: r.viewer_follows,
    canSeeLists: viewer.id === r.id || viewer.isAdmin,
  };
}
