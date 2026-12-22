"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { q } from "@/lib/db.ts";
import { recentAttempts, recordAttempt, requireUser } from "@/lib/auth.ts";
import { codesMatch, normalizeCode } from "@/lib/debrief.ts";
import { boardStanding, keptRanks, missionBoard, pad2, rankFor } from "@/lib/progress.ts";
import { expectedCodes } from "@/lib/variants/store.ts";
import { notifyFollowers } from "@/lib/accountEmail.ts";
import { emailConfigured } from "@/lib/email.ts";
import type { FormState } from "./auth.ts";

const MAX_WRONG_PER_HOUR = 12;

export async function submitDebrief(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser();
  const slug = String(fd.get("slug") ?? "");
  const typed = String(fd.get("code") ?? "");
  if (normalizeCode(typed).length !== 8)
    return { error: "A debrief code has 8 characters, like ABCD-EFGH. Copy it from the end of the pytest report.", values: { code: typed } };

  const board = await missionBoard(user.id, user.isAdmin);
  const mission = board.find((m) => m.slug === slug);
  if (!mission) return { error: "That mission isn't available." };
  if (mission.status === "complete") return { ok: "This mission is already logged." };
  if (mission.status === "locked") return { error: `Finish mission ${pad2(mission.lockedBy ?? 0)} first.` };

  const subject = String(user.id);
  if ((await recentAttempts("debrief", subject, 60)) >= MAX_WRONG_PER_HOUR)
    return { error: "Too many wrong codes this hour. Take a break and try again later." };

  // The code is built from this agent's right answers. Every stored version of the lesson is tried, so a
  // student who downloaded before the instructor changed the lesson still gets through.
  const expected = await expectedCodes(slug, user.agent_id);
  if (!expected.some((code) => codesMatch(code, typed))) {
    await recordAttempt("debrief", subject);
    return {
      error:
        "That code doesn't match. Copy it exactly as pytest printed it, from a copy of this mission " +
        "downloaded while signed in as you.",
      values: { code: typed },
    };
  }

  const logged = await q("insert into completions (user_id, lesson_id) values ($1, $2) on conflict do nothing returning 1", [
    user.id,
    mission.id,
  ]);
  revalidatePath("/dashboard");
  if (!logged.length) return { ok: "This mission is already logged." }; // a second tab got there first

  const kept = (await keptRanks([user.id])).get(user.id) ?? [];
  const boardNow = board.map((m) => (m.id === mission.id ? { ...m, status: "complete" as const } : m));
  const oldRank = rankFor(boardStanding(board, kept));
  const newRank = rankFor(boardStanding(boardNow, kept));
  let promo = "";
  if (newRank.level > oldRank.level) {
    promo = ` Promotion: you are now a ${newRank.name}.`;
    const row = await q<{ id: number }>("insert into rank_ups (user_id, rank, points) values ($1, $2, $3) returning id", [
      user.id,
      newRank.name,
      newRank.points,
    ]);
    if (emailConfigured()) {
      const agent = { id: user.id, codename: user.codename, agentId: user.agent_id };
      after(() => notifyFollowers(row[0].id, agent, newRank.name, newRank.points));
    }
  }
  return { ok: `Mission ${pad2(mission.number)} logged: +${mission.points} pts.${promo}` };
}

/**
 * The dashboard showed this agent the missions that went live up to `upTo` (the newest one it listed as new), so
 * they've seen them: no "new missions" email about those. Called by the page once it's on screen, not while it renders.
 */
export async function markMissionsSeen(upTo: string): Promise<void> {
  const user = await requireUser();
  const at = new Date(String(upTo).slice(0, 40));
  if (Number.isNaN(at.getTime())) return;
  await q("update users set missions_seen_at = greatest(missions_seen_at, least($2::timestamptz, now())) where id = $1", [
    user.id,
    at.toISOString(),
  ]);
}

/** Account page: "Email me about new missions". */
export async function setNotifyMissions(fd: FormData): Promise<void> {
  const user = await requireUser();
  await q("update users set notify_missions = $1 where id = $2", [fd.get("value") === "true", user.id]);
  revalidatePath("/account");
}
