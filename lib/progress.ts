// Mission board, unlocking and ranks.

import { getSetting, q } from "./db.ts";

export type MissionStatus = "complete" | "active" | "ready" | "locked";

export type Mission = {
  id: number;
  slug: string;
  number: number;
  title: string;
  topic: string;
  teaser: string;
  status: MissionStatus;
  completedAt: string | null;
  downloadedAt: string | null;
  lockedBy: number | null; // mission number to finish first
};

export const RANKS = [
  { min: 0, name: "Recruit" },
  { min: 1, name: "Cadet" },
  { min: 3, name: "Field Agent" },
  { min: 6, name: "Special Agent" },
  { min: 10, name: "Senior Agent" },
  { min: 15, name: "Section Chief" },
  { min: 22, name: "Spymaster" },
];

export function rankFor(completed: number) {
  let level = 0;
  for (let i = 0; i < RANKS.length; i++) if (completed >= RANKS[i].min) level = i;
  const next = RANKS[level + 1] ?? null;
  return {
    name: RANKS[level].name,
    level: level + 1,
    next: next ? { name: next.name, missionsToGo: next.min - completed } : null,
  };
}

export async function sequentialUnlock(): Promise<boolean> {
  return (await getSetting("sequential_unlock", "true")) === "true";
}

/** Published missions in order, with this agent's status on each. */
export async function missionBoard(userId: number, isAdmin = false): Promise<Mission[]> {
  const rows = await q<{
    id: number;
    slug: string;
    number: number;
    title: string;
    topic: string;
    teaser: string;
    completed_at: string | null;
    first_at: string | null;
  }>(
    `select l.id, l.slug, l.number, l.title, l.topic, l.teaser, c.completed_at, d.first_at
       from lessons l
       left join completions c on c.lesson_id = l.id and c.user_id = $1
       left join downloads d on d.lesson_id = l.id and d.user_id = $1
      where l.published
      order by l.number, l.slug`,
    [userId],
  );
  const sequential = await sequentialUnlock();
  let previous: { number: number; done: boolean } | null = null;
  return rows.map((r) => {
    const done = r.completed_at !== null;
    const locked = sequential && !isAdmin && previous !== null && !previous.done && !done;
    const status: MissionStatus = done ? "complete" : locked ? "locked" : r.first_at ? "active" : "ready";
    const lockedBy = locked && previous ? previous.number : null;
    previous = { number: r.number, done };
    return {
      id: r.id,
      slug: r.slug,
      number: r.number,
      title: r.title,
      topic: r.topic,
      teaser: r.teaser,
      status,
      completedAt: r.completed_at,
      downloadedAt: r.first_at,
      lockedBy,
    };
  });
}

export const pad2 = (n: number) => String(n).padStart(2, "0");
