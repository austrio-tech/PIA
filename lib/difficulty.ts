// Mission difficulty levels and what a finished mission is worth. Points decide an agent's rank, so changing a
// number here re-ranks everyone (nothing is stored per agent). Beginner = 10 keeps the ranks agents had when
// ranks were counted in missions (see RANKS in progress.ts).

export const TIERS = [
  { key: "beginner", name: "Beginner", points: 10 },
  { key: "easy", name: "Easy", points: 15 },
  { key: "intermediate", name: "Intermediate", points: 25 },
  { key: "hard", name: "Hard", points: 40 },
  { key: "veteran", name: "Veteran", points: 60 },
  { key: "hacker", name: "Hacker", points: 100 },
] as const;

export type TierKey = (typeof TIERS)[number]["key"];
export type Tier = (typeof TIERS)[number];

export const DEFAULT_TIER: TierKey = "beginner";

export function isTier(key: string): key is TierKey {
  return TIERS.some((t) => t.key === key);
}

/** The level for a stored key; anything unknown counts as Beginner. */
export function tierOf(key: string | null | undefined): Tier {
  return TIERS.find((t) => t.key === key) ?? TIERS[0];
}

export const pointsFor = (key: string | null | undefined) => tierOf(key).points;

/** "Easy", "easy", "Veterans", "HACKER" -> the key, or null. For the optional "Difficulty:" line in main.py. */
export function parseTier(text: string): TierKey | null {
  const word = text.trim().toLowerCase().replace(/s$/, "");
  return TIERS.find((t) => t.key === word)?.key ?? null;
}

/** SQL: the points a lesson row is worth (`alias` is the lessons table's alias). Built from TIERS only. */
export function pointsSql(alias: string): string {
  return `(case ${alias}.difficulty ${TIERS.map((t) => `when '${t.key}' then ${t.points}`).join(" ")} else ${TIERS[0].points} end)`;
}
