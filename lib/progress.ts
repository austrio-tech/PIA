// Mission board, unlocking, points and ranks.

import { getSetting, q } from "./db.ts";
import { TIERS, pointsFor, pointsSql, tierOf, type TierKey } from "./difficulty.ts";

export type MissionStatus = "complete" | "active" | "ready" | "locked";

export type Mission = {
  id: number;
  slug: string;
  number: number;
  title: string;
  topic: string;
  teaser: string;
  difficulty: TierKey;
  points: number;
  status: MissionStatus;
  completedAt: string | null;
  downloadedAt: string | null;
  publishedAt: string | null; // when it first went live (ISO), null for missions live before new-mission tracking
  lockedBy: number | null; // mission number to finish first (in the same level)
};

// Ranks go by points, sized for 30 missions in each level: 300 + 450 + 750 + 1200 + 1800 + 3000 = 7500 points. The
// top two also need every published mission of a level (`clear`), so points alone never reach them. A rank needs
// everything the ranks before it need. The first four are as they were when ranks were counted in missions (x 10).
export const RANKS: { min: number; name: string; clear?: TierKey }[] = [
  { min: 0, name: "Recruit" },
  { min: 10, name: "Cadet" },
  { min: 30, name: "Field Agent" },
  { min: 60, name: "Special Agent" },
  { min: 300, name: "Senior Agent" },
  { min: 750, name: "Section Chief" },
  { min: 1500, name: "Station Chief" },
  { min: 2700, name: "Spymaster" },
  { min: 4500, name: "Ghost", clear: "veteran" },
  { min: 7500, name: "Legend", clear: "hacker" },
];

/** What a rank is worked out from. */
export type Standing = {
  points: number;
  cleared: Partial<Record<TierKey, [done: number, total: number]>>; // published missions in each level
  kept: string[]; // ranks this agent was promoted to before (rank_ups): a promotion is never taken back
};

export type Rank = {
  name: string;
  level: number; // 1-based clearance level
  points: number;
  next: {
    name: string;
    at: number;
    pointsToGo: number;
    missions: { key: TierKey; tier: string; done: number; total: number }[]; // levels to clear first (finished ones left out)
  } | null;
  pct: number; // how far through this rank, towards the next one (100 at the top rank)
};

export function rankFor({ points, cleared, kept }: Standing): Rank {
  const levelDone = (tier: TierKey) => cleared[tier] ?? [0, 0];
  const isClear = (tier: TierKey) => levelDone(tier)[1] > 0 && levelDone(tier)[0] >= levelDone(tier)[1];
  let i = 0;
  while (i + 1 < RANKS.length) {
    const r = RANKS[i + 1];
    if (points < r.min || (r.clear && !isClear(r.clear))) break;
    i++;
  }
  i = Math.max(i, ...kept.map((name) => RANKS.findIndex((r) => r.name === name)));

  const next = RANKS[i + 1] ?? null;
  const missions = next
    ? RANKS.slice(0, i + 2)
        .flatMap((r) => (r.clear && !isClear(r.clear) ? [r.clear] : []))
        .map((key) => ({ key, tier: tierOf(key).name, done: levelDone(key)[0], total: levelDone(key)[1] }))
    : [];
  // The bar follows whichever part of the next rank is furthest behind.
  const parts = next
    ? [(points - RANKS[i].min) / (next.min - RANKS[i].min), ...missions.map((m) => (m.total ? m.done / m.total : 0))]
    : [1];
  return {
    name: RANKS[i].name,
    level: i + 1,
    points,
    next: next ? { name: next.name, at: next.min, pointsToGo: Math.max(0, next.min - points), missions } : null,
    pct: Math.max(0, Math.min(100, Math.floor(Math.min(...parts) * 100))),
  };
}

/** SQL columns `points`, `cleared` and `kept` (a Standing) for the users row aliased `u`. */
export const STANDING_SQL = `
  (select coalesce(sum(${pointsSql("l")}), 0)::int
     from completions c join lessons l on l.id = c.lesson_id where c.user_id = u.id) as points,
  (select coalesce(json_object_agg(t.difficulty, json_build_array(t.done, t.total)), '{}'::json)
     from (select l.difficulty, count(*)::int as total, count(c.lesson_id)::int as done
             from lessons l left join completions c on c.lesson_id = l.id and c.user_id = u.id
            where l.published group by l.difficulty) t) as cleared,
  (select coalesce(json_agg(distinct r.rank), '[]'::json) from rank_ups r where r.user_id = u.id) as kept`;

/** The ranks these agents were promoted to. */
export async function keptRanks(userIds: number[]): Promise<Map<number, string[]>> {
  const out = new Map<number, string[]>(userIds.map((id) => [id, []]));
  if (!userIds.length) return out;
  const rows = await q<{ user_id: number; rank: string }>(
    "select distinct user_id, rank from rank_ups where user_id = any($1::int[])",
    [userIds],
  );
  for (const r of rows) out.get(r.user_id)?.push(r.rank);
  return out;
}

export async function sequentialUnlock(): Promise<boolean> {
  return (await getSetting("sequential_unlock", "true")) === "true";
}

/** One published lesson joined with one agent's completion and first download. */
export type BoardRow = {
  id: number;
  slug: string;
  number: number;
  title: string;
  topic: string;
  teaser: string;
  difficulty: string;
  published_at: string | Date | null;
  completed_at: string | null;
  first_at: string | null;
};

const iso = (d: string | Date | null) => (d === null ? null : new Date(d).toISOString());

/**
 * Published missions in order, with this agent's status on each. Every level starts open: an agent can begin at any
 * level. Inside a level, with "unlock in order" on, a mission opens once the one before it (in that level) is done.
 */
export async function missionBoard(userId: number, isAdmin = false): Promise<Mission[]> {
  const rows = await q<BoardRow>(
    `select l.id, l.slug, l.number, l.title, l.topic, l.teaser, l.difficulty, l.published_at, c.completed_at, d.first_at
       from lessons l
       left join completions c on c.lesson_id = l.id and c.user_id = $1
       left join downloads d on d.lesson_id = l.id and d.user_id = $1
      where l.published
      order by l.number, l.slug`,
    [userId],
  );
  return buildBoard(rows, await sequentialUnlock(), isAdmin);
}

/** The unlock rule, on rows already in board order (number, slug). Also used for many agents at once. */
export function buildBoard(rows: BoardRow[], sequential: boolean, isAdmin = false): Mission[] {
  const previous = new Map<TierKey, { number: number; done: boolean }>();
  return rows.map((r) => {
    const tier = tierOf(r.difficulty).key;
    const before = previous.get(tier) ?? null;
    const done = r.completed_at !== null;
    const locked = sequential && !isAdmin && before !== null && !before.done && !done;
    const status: MissionStatus = done ? "complete" : locked ? "locked" : r.first_at ? "active" : "ready";
    previous.set(tier, { number: r.number, done });
    return {
      id: r.id,
      slug: r.slug,
      number: r.number,
      title: r.title,
      topic: r.topic,
      teaser: r.teaser,
      difficulty: tier,
      points: pointsFor(tier),
      status,
      completedAt: r.completed_at,
      downloadedAt: r.first_at,
      publishedAt: iso(r.published_at),
      lockedBy: locked && before ? before.number : null,
    };
  });
}

// ---------- new missions ----------

/** How long a mission keeps its NEW tag after going live (unless the agent downloads or finishes it first). */
export const NEW_TAG_DAYS = 14;

const time = (d: string | Date | null | undefined) => (d ? new Date(d).getTime() : NaN);

/** Not started yet (not downloaded, not finished), so "new" can still apply. */
const untouched = (m: Mission) => m.status === "ready" || m.status === "locked";

/** Missions that went live after `seenAt` and this agent hasn't touched: "new since your last visit". */
export function unseenMissions(board: Mission[], seenAt: string | Date | null): Mission[] {
  const seen = time(seenAt);
  return board.filter((m) => untouched(m) && time(m.publishedAt) > seen); // no date on either side: not new
}

/** The NEW tag: went live after the agent joined, in the last NEW_TAG_DAYS days, and not started yet. */
export function isNewMission(m: Mission, joinedAt: string | Date, now = Date.now()): boolean {
  const at = time(m.publishedAt);
  return untouched(m) && at > time(joinedAt) && now - at < NEW_TAG_DAYS * 86_400_000;
}

/** Points earned on a board: the sum over completed missions. */
export const boardPoints = (board: Mission[]) =>
  board.reduce((n, m) => n + (m.status === "complete" ? m.points : 0), 0);

/** An agent's standing from their board (the dashboard's own data). */
export function boardStanding(board: Mission[], kept: string[]): Standing {
  const cleared = Object.fromEntries(
    tierProgress(board).map((t) => [t.key, [t.done, t.total] as [number, number]]),
  );
  return { points: boardPoints(board), cleared, kept };
}

export type TierProgress = { key: TierKey; name: string; points: number; total: number; done: number };

/** Every level with its mission count and how many this agent finished (levels with no missions included). */
export function tierProgress(board: Mission[]): TierProgress[] {
  return TIERS.map((t) => {
    const inTier = board.filter((m) => m.difficulty === t.key);
    return {
      key: t.key,
      name: t.name,
      points: t.points,
      total: inTier.length,
      done: inTier.filter((m) => m.status === "complete").length,
    };
  });
}

export const pad2 = (n: number) => String(n).padStart(2, "0");
