// Mission board, unlocking, points and ranks.

import { getSetting, q } from "./db.ts";
import { TIERS, pointsFor, tierOf, type TierKey } from "./difficulty.ts";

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
  lockedBy: number | null; // mission number to finish first (in the same level)
};

// Ranks by points. A Beginner mission is worth 10, so these are the old mission counts x 10: nobody's rank changed
// when ranks moved from missions to points.
export const RANKS = [
  { min: 0, name: "Recruit" },
  { min: 10, name: "Cadet" },
  { min: 30, name: "Field Agent" },
  { min: 60, name: "Special Agent" },
  { min: 100, name: "Senior Agent" },
  { min: 150, name: "Section Chief" },
  { min: 220, name: "Spymaster" },
];

export type Rank = {
  name: string;
  level: number; // 1-based clearance level
  points: number;
  next: { name: string; at: number; pointsToGo: number } | null;
  pct: number; // how far through this rank, towards the next one (100 at the top rank)
};

export function rankFor(points: number): Rank {
  let i = 0;
  for (let k = 0; k < RANKS.length; k++) if (points >= RANKS[k].min) i = k;
  const next = RANKS[i + 1] ?? null;
  const pct = next ? Math.round(((points - RANKS[i].min) / (next.min - RANKS[i].min)) * 100) : 100;
  return {
    name: RANKS[i].name,
    level: i + 1,
    points,
    next: next ? { name: next.name, at: next.min, pointsToGo: next.min - points } : null,
    pct: Math.max(0, Math.min(100, pct)),
  };
}

export async function sequentialUnlock(): Promise<boolean> {
  return (await getSetting("sequential_unlock", "true")) === "true";
}

/**
 * Published missions in order, with this agent's status on each. Every level starts open: an agent can begin at any
 * level. Inside a level, with "unlock in order" on, a mission opens once the one before it (in that level) is done.
 */
export async function missionBoard(userId: number, isAdmin = false): Promise<Mission[]> {
  const rows = await q<{
    id: number;
    slug: string;
    number: number;
    title: string;
    topic: string;
    teaser: string;
    difficulty: string;
    completed_at: string | null;
    first_at: string | null;
  }>(
    `select l.id, l.slug, l.number, l.title, l.topic, l.teaser, l.difficulty, c.completed_at, d.first_at
       from lessons l
       left join completions c on c.lesson_id = l.id and c.user_id = $1
       left join downloads d on d.lesson_id = l.id and d.user_id = $1
      where l.published
      order by l.number, l.slug`,
    [userId],
  );
  const sequential = await sequentialUnlock();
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
      lockedBy: locked && before ? before.number : null,
    };
  });
}

/** Points earned on a board: the sum over completed missions. */
export const boardPoints = (board: Mission[]) =>
  board.reduce((n, m) => n + (m.status === "complete" ? m.points : 0), 0);

/** Points for any agent (profiles, the admin list), from their completions and the lessons' current levels. */
export async function pointsOf(userId: number): Promise<number> {
  const rows = await q<{ difficulty: string }>(
    `select l.difficulty from completions c join lessons l on l.id = c.lesson_id where c.user_id = $1`,
    [userId],
  );
  return rows.reduce((n, r) => n + pointsFor(r.difficulty), 0);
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
