// Agent badges. Who earns which badge for progress is still to be decided with the instructor; for now the only
// badge is the Director badge, which the admin holds, so the design can be seen and downloaded.
// A badge is worked out from who the agent is, never stored, so new rules apply to everyone at once.

export type BadgeTone = "gold" | "silver" | "bronze";

export type Badge = {
  key: string;
  title: string; // on the badge's ribbon, in capitals
  name: string; // shown under the badge
  description: string;
  tone: BadgeTone;
};

export const BADGES = {
  director: {
    key: "director",
    title: "DIRECTOR",
    name: "Director of the Agency",
    description: "Runs the Python Intelligence Agency: writes the missions and briefs the agents.",
    tone: "gold",
  },
} satisfies Record<string, Badge>;

export function badgesFor(agent: { isAdmin: boolean }): Badge[] {
  return agent.isAdmin ? [BADGES.director] : [];
}
