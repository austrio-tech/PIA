"use server";

import { revalidatePath } from "next/cache";
import { q } from "@/lib/db.ts";
import { recentAttempts, recordAttempt, requireUser } from "@/lib/auth.ts";
import { codesMatch, normalizeCode } from "@/lib/debrief.ts";
import { missionBoard, pad2, rankFor } from "@/lib/progress.ts";
import { expectedCodes } from "@/lib/variants/store.ts";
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

  const before = board.filter((m) => m.status === "complete").length;
  await q("insert into completions (user_id, lesson_id) values ($1, $2) on conflict do nothing", [user.id, mission.id]);
  revalidatePath("/dashboard");

  const oldRank = rankFor(before);
  const newRank = rankFor(before + 1);
  const promo = newRank.name !== oldRank.name ? ` Promotion: you are now a ${newRank.name}.` : "";
  return { ok: `Mission ${pad2(mission.number)} logged.${promo}` };
}
