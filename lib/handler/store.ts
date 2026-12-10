// The Handler's records: conversations, limits and the on/off switch.

import { getSetting, q } from "../db.ts";
import { PLACEHOLDER } from "../variants/build.ts";
import { lessonBySlug, studentFiles } from "../variants/store.ts";
import { parseMission, type MissionDoc, type Part } from "./mission.ts";

export const MAX_QUESTION_CHARS = 3000;
const HISTORY_MESSAGES = 6; // the last 3 questions and answers, like the CBT / CB-Auto bots

export function dailyLimit(): number {
  const n = Number(process.env.HANDLER_DAILY_LIMIT);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 25;
}

export async function handlerEnabled(): Promise<boolean> {
  return (await getSetting("handler_enabled", "true")) === "true";
}

export async function questionsToday(userId: number): Promise<number> {
  const rows = await q<{ n: number }>(
    `select count(*)::int as n from chat_messages
      where user_id = $1 and role = 'user' and created_at > now() - interval '24 hours'`,
    [userId],
  );
  return rows[0]?.n ?? 0;
}

const decode = (b64: string | null) => (b64 ? Buffer.from(b64, "base64").toString("utf8") : "");

/** A lesson template with its placeholders shown as plain names (for listing parts). */
const plainTemplate = (text: string) => text.replace(PLACEHOLDER, (_all, name: string) => `<${name}>`);

// The Handler sees a SAMPLE agent's copy of the lesson, never the asking student's own values: so it can
// talk about real Python, but it can't work out this student's answers.
const SAMPLE_AGENT = "PIA-SAMPLE";

/** main.py (parsed), test_main.py and the field guide of one lesson, as a sample agent would get them. */
export async function lessonSources(
  slug: string,
): Promise<{ doc: MissionDoc; tests: string; guide: string } | null> {
  const lesson = await lessonBySlug(slug);
  if (!lesson?.files["main.py"]) return null;
  const dec = new TextDecoder();
  const guide = lesson.files["guide.md"] ? dec.decode(lesson.files["guide.md"]) : "";
  let files = lesson.files;
  try {
    files = (await studentFiles(lesson, SAMPLE_AGENT))?.files ?? lesson.files;
  } catch (e) {
    console.error(`[handler] couldn't build the sample copy of ${slug}:`, e);
  }
  const text = (name: string) => (files[name] ? plainTemplate(dec.decode(files[name])) : "");
  return { doc: parseMission(text("main.py")), tests: text("test_main.py"), guide };
}

/** The field-guide section(s) for the parts in focus ("## Lock 3: ..." matches the part with key lock3). */
export function guideFor(guide: string, focus: Part[]): string {
  if (!guide || !focus.length) return "";
  const keys = new Set(focus.map((p) => p.key));
  const picked: string[] = [];
  let current: string[] | null = null;
  for (const line of guide.replace(/\r\n/g, "\n").split("\n")) {
    const h = line.match(/^##\s+(.+)$/);
    if (h) {
      if (current) picked.push(current.join("\n").trim());
      const key = h[1].split(":")[0].trim().toLowerCase().replace(/^the\s+/, "").replace(/\s+/g, "");
      current = keys.has(key) ? [line] : null;
    } else if (current) current.push(line);
  }
  if (current) picked.push(current.join("\n").trim());
  return picked.join("\n\n");
}

/** The parts (locks, stations...) of several lessons, for the "which part?" picker. */
export async function lessonParts(lessonIds: number[]): Promise<Record<number, { key: string; label: string }[]>> {
  if (!lessonIds.length) return {};
  const rows = await q<{ id: number; main: string | null }>(
    `select id, files->>'main.py' as main from lessons where id = any($1::int[])`,
    [lessonIds],
  );
  const out: Record<number, { key: string; label: string }[]> = {};
  for (const r of rows)
    out[r.id] = parseMission(plainTemplate(decode(r.main))).parts.map((p) => ({ key: p.key, label: p.label }));
  return out;
}

/** Recent turns about this mission, oldest first: what the model gets as memory. */
export async function recentTurns(userId: number, lessonId: number) {
  const rows = await q<{ role: "user" | "assistant"; content: string }>(
    `select role, content from chat_messages
      where user_id = $1 and lesson_id = $2 and not archived and created_at > now() - interval '6 hours'
      order by id desc limit $3`,
    [userId, lessonId, HISTORY_MESSAGES],
  );
  const turns = rows.reverse();
  while (turns.length && turns[0].role !== "user") turns.shift(); // start on a question
  return turns;
}

export async function saveExchange(opts: {
  userId: number;
  lessonId: number;
  focus: string;
  question: string;
  answer: string;
  flagged: boolean;
}): Promise<{ questionId: number; answerId: number }> {
  const [qRow] = await q<{ id: number }>(
    `insert into chat_messages (user_id, lesson_id, role, content, focus)
     values ($1, $2, 'user', $3, $4) returning id`,
    [opts.userId, opts.lessonId, opts.question, opts.focus],
  );
  const [aRow] = await q<{ id: number }>(
    `insert into chat_messages (user_id, lesson_id, role, content, focus, reply_to, flagged)
     values ($1, $2, 'assistant', $3, $4, $5, $6) returning id`,
    [opts.userId, opts.lessonId, opts.answer, opts.focus, qRow.id, opts.flagged],
  );
  return { questionId: qRow.id, answerId: aRow.id };
}

export type StoredMessage = {
  id: number;
  role: "user" | "assistant";
  content: string;
  focus: string;
  flagged: boolean;
  slug: string | null;
  number: number | null;
};

/** The agent's open conversation (what the chat window shows). */
export async function conversation(userId: number, limit = 40): Promise<StoredMessage[]> {
  const rows = await q<StoredMessage>(
    `select m.id, m.role, m.content, m.focus, m.flagged, l.slug, l.number
       from chat_messages m left join lessons l on l.id = m.lesson_id
      where m.user_id = $1 and not m.archived
      order by m.id desc limit $2`,
    [userId, limit],
  );
  return rows.reverse();
}

export async function archiveConversation(userId: number): Promise<void> {
  await q("update chat_messages set archived = true where user_id = $1 and not archived", [userId]);
}
