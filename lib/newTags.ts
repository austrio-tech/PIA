// The NEW tag on a mission. It shows until the agent has seen the mission on the dashboard, and for at most
// NEW_TAG_HOURS after that. When it was seen is kept in a small cookie in the agent's own browser: on another device
// a mission they've already seen simply has no tag. Used by the browser too, so nothing from the server in here.

export const NEW_COOKIE = "pia_new";
export const NEW_TAG_HOURS = 24;
const LIFE = NEW_TAG_HOURS * 3600; // seconds

/** Mission id -> when its tag goes away (seconds). Cookie: "PIA-XXXXX.12-<end>.13-<end>", with <end> in base 36. */
export function readNewTags(cookie: string | undefined, agentId: string, now = Date.now()): Map<number, number> {
  const [owner, ...items] = (cookie ?? "").split(".");
  const tags = new Map<number, number>();
  if (owner !== agentId) return tags; // another agent used this browser
  const sec = now / 1000;
  for (const item of items) {
    const [id, end] = [Number(item.split("-")[0]), parseInt(item.split("-")[1] ?? "", 36)];
    if (Number.isInteger(id) && id > 0 && end > sec && end <= sec + LIFE + 60) tags.set(id, end);
  }
  return tags;
}

/** The cookie after these missions were seen. One that was seen before keeps its own end. */
export function seeMissions(cookie: string | undefined, agentId: string, ids: number[], now = Date.now()): string {
  const tags = readNewTags(cookie, agentId, now);
  for (const id of ids) if (!tags.has(id)) tags.set(id, Math.floor(now / 1000) + LIFE);
  return [agentId, ...[...tags].slice(-200).map(([id, end]) => `${id}-${end.toString(36)}`)].join(".");
}
