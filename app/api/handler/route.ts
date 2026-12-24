// POST /api/handler  { slug, part?, message }  ->  { reply, mission, focus, flagged, left }
// The Handler: a tutor that helps agents think, and never fills in their blanks.

import { getCurrentUser, recentAttempts, recordAttempt } from "@/lib/auth.ts";
import { missionBoard, pad2 } from "@/lib/progress.ts";
import { detectMission, detectParts, testsFor } from "@/lib/handler/mission.ts";
import { buildSystemPrompt } from "@/lib/handler/prompt.ts";
import { askModel, handlerConfigured, HandlerError, type ChatMessage } from "@/lib/handler/llm.ts";
import { arabicToEnglish } from "@/lib/handler/arabic.ts";
import { getI18n } from "@/lib/i18n/server.ts";
import { redactBlanks } from "@/lib/handler/guard.ts";
import {
  dailyLimit,
  guideFor,
  handlerEnabled,
  lessonSources,
  MAX_QUESTION_CHARS,
  questionsToday,
  recentTurns,
  saveExchange,
} from "@/lib/handler/store.ts";

export const maxDuration = 120;

const fail = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(req: Request) {
  const { lang, t } = await getI18n();
  const m = t.handler;
  // Only this site's own pages may call it.
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin && host) {
    let from = "";
    try {
      from = new URL(origin).host;
    } catch {
      // "null" or junk: refused below
    }
    if (from !== host) return fail("Not allowed.", 403);
  }
  if (!req.headers.get("content-type")?.includes("application/json")) return fail("Bad request.", 415);
  const user = await getCurrentUser();
  if (!user) return fail(m.signInFirst, 401);

  let body: { slug?: unknown; part?: unknown; message?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail("Bad request.", 400);
  }
  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) return fail(m.typeFirst, 400);
  if (message.length > MAX_QUESTION_CHARS)
    return fail(m.tooLong(MAX_QUESTION_CHARS), 400);

  if (!handlerConfigured())
    return fail(user.isAdmin ? m.needsKey : m.offDuty, 503);
  if (!user.isAdmin && !(await handlerEnabled())) return fail(m.offDuty, 503);

  const subject = String(user.id);
  if ((await recentAttempts("handler", subject, 1)) >= 6) return fail(m.slowDown, 429);
  const used = await questionsToday(user.id);
  const limit = dailyLimit();
  if (!user.isAdmin && used >= limit)
    return fail(m.dailyLimit(limit), 429);
  await recordAttempt("handler", subject);

  // Which mission: one named in the question, otherwise the one picked in the chat.
  const board = (await missionBoard(user.id, user.isAdmin)).filter((b) => b.status !== "locked");
  const picked = board.find((b) => b.slug === body.slug) ?? null;
  const asked = arabicToEnglish(message); // unchanged unless it names a part or mission in Arabic
  const named = detectMission(asked, board);
  const mission = named ?? picked;
  if (!mission) return fail(m.pickMission, 400);

  const sources = await lessonSources(mission.slug);
  if (!sources) return fail(m.noBriefing, 404);
  const { doc, tests, guide } = sources;

  // Which part: one named in the question, otherwise the one picked in the chat.
  let focus = detectParts(asked, doc);
  if (!focus.length && mission === picked && typeof body.part === "string") {
    const p = doc.parts.find((x) => x.key === body.part);
    if (p) focus = [p];
  }

  const system = buildSystemPrompt({
    mission,
    missionsSoFar: board.filter((b) => b.number <= mission.number),
    doc,
    focus,
    tests: testsFor(tests, focus),
    guide: guideFor(guide, focus),
    lang,
  });
  const history = await recentTurns(user.id, mission.id);
  const messages: ChatMessage[] = [{ role: "system", content: system }, ...history, { role: "user", content: message }];

  let raw: string;
  try {
    raw = (await askModel(messages)).text;
  } catch (e) {
    if (e instanceof HandlerError) return fail(m[e.kind], e.status);
    console.error("[handler]", e);
    return fail(m.lineDead, 502);
  }

  const { text, redacted } = redactBlanks(raw, doc.blanks, message, doc.functions, doc.updates, m.blankedNote);
  const focusLabel = focus.map((p) => p.label).join(" + ");
  const saved = await saveExchange({
    userId: user.id,
    lessonId: mission.id,
    focus: focusLabel,
    question: message,
    answer: text,
    flagged: redacted.length > 0,
  });

  return Response.json({
    reply: text,
    ids: saved,
    mission: { slug: mission.slug, number: pad2(mission.number), title: mission.title },
    focus: focusLabel,
    flagged: redacted.length > 0,
    left: user.isAdmin ? null : Math.max(0, limit - used - 1),
  });
}
