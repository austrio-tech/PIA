// "New missions" emails. The instructor presses "Announce new missions" on the Admin page, usually a day or two
// after missions go live. Each agent gets at most one email per press, listing the missions that went live since
// they last saw the mission list, and only if:
//   - their email is confirmed, they haven't turned these emails off, and they aren't an admin;
//   - at least one of those missions is open to them right now (they're waiting for it, not still working through
//     the missions before it in that level);
//   - they haven't already had an email about that open mission.
// Agents who signed in and saw the new missions (the dashboard marks them as seen) get nothing.

import { q } from "./db.ts";
import { adminEmails } from "./auth.ts";
import { boardStanding, buildBoard, keptRanks, pad2, rankFor, sequentialUnlock, unseenMissions, type BoardRow } from "./progress.ts";
import { tierOf, type TierKey } from "./difficulty.ts";
import { deliver, mailRoom } from "./accountEmail.ts";
import { newMissionsMessage, siteUrl, type NewMissionLine } from "./email.ts";

const MAX_CANDIDATES = 5000; // agents looked at per press
export const MAX_PER_RUN = 60; // emails per press, so one press stays well inside a server function's time limit
const PARALLEL = 4; // emails on their way at once
const TIME_BUDGET_MS = 45_000; // no new email starts after this; the rest wait for the next press
const RECENT_DAYS = 30; // missions listed on the Admin page

export type Recipient = {
  userId: number;
  email: string;
  codename: string;
  missions: NewMissionLine[];
  newest: string; // ISO: the newest mission in the email (stored as missions_emailed_at once sent)
  points: number;
  rank: string;
  tier: TierKey; // the level tab the email's button opens
};

export type RecentMission = { slug: string; number: number; title: string; level: string; publishedAt: string; downloadable: boolean };

export type AnnouncePlan = {
  recent: RecentMission[];
  recipients: Recipient[];
  notWaiting: number; // haven't seen a new mission, but none of the new ones is open to them yet
  capped: boolean; // more agents than MAX_CANDIDATES: the rest are looked at on a later press
};

const time = (d: string | Date | null) => (d ? new Date(d).getTime() : -Infinity);

type LessonRow = Omit<BoardRow, "completed_at" | "first_at"> & { downloadable: boolean };

/** Who would get an email right now, and why the others wouldn't. Reads only; sends nothing. */
export async function planAnnouncement(): Promise<AnnouncePlan> {
  const lessons = await q<LessonRow>(
    `select l.id, l.slug, l.number, l.title, l.topic, l.teaser, l.difficulty, l.published_at,
            exists (select 1 from lesson_generators g where g.slug = l.slug) as downloadable
       from lessons l
      where l.published
      order by l.number, l.slug`,
  );
  const recent = lessons
    .filter((l) => time(l.published_at) > Date.now() - RECENT_DAYS * 86_400_000)
    .map((l) => ({
      slug: l.slug,
      number: l.number,
      title: l.title,
      level: tierOf(l.difficulty).name,
      publishedAt: new Date(l.published_at!).toISOString(),
      downloadable: l.downloadable,
    }));
  const plan: AnnouncePlan = { recent, recipients: [], notWaiting: 0, capped: false };
  if (!lessons.some((l) => l.published_at !== null && l.downloadable)) return plan;

  // Agents with at least one new mission they haven't seen, started, or been emailed about. The per-agent rules
  // (open to them right now) run below, on the same board the dashboard shows.
  const candidates = await q<{
    id: number;
    email: string;
    codename: string;
    missions_seen_at: string | Date;
    missions_emailed_at: string | Date | null;
  }>(
    `select u.id, u.email, u.codename, u.missions_seen_at, u.missions_emailed_at
       from users u
      where u.email_verified_at is not null and u.notify_missions
        and not (lower(u.email) = any($1::text[]))
        and exists (
          select 1 from lessons l
           where l.published and l.published_at > u.missions_seen_at
             and l.published_at > coalesce(u.missions_emailed_at, '-infinity'::timestamptz)
             and exists (select 1 from lesson_generators g where g.slug = l.slug)
             and not exists (select 1 from completions c where c.user_id = u.id and c.lesson_id = l.id)
             and not exists (select 1 from downloads d where d.user_id = u.id and d.lesson_id = l.id))
      order by u.id
      limit ${MAX_CANDIDATES + 1}`,
    [adminEmails()],
  );
  plan.capped = candidates.length > MAX_CANDIDATES;
  const agents = candidates.slice(0, MAX_CANDIDATES);
  if (!agents.length) return plan;

  const ids = agents.map((a) => a.id);
  const [completions, downloads, sequential, kept] = await Promise.all([
    q<{ user_id: number; lesson_id: number; completed_at: string }>(
      "select user_id, lesson_id, completed_at from completions where user_id = any($1::int[])",
      [ids],
    ),
    q<{ user_id: number; lesson_id: number; first_at: string }>(
      "select user_id, lesson_id, first_at from downloads where user_id = any($1::int[])",
      [ids],
    ),
    sequentialUnlock(),
    keptRanks(ids),
  ]);
  const done = new Map(completions.map((c) => [`${c.user_id}:${c.lesson_id}`, c.completed_at]));
  const got = new Map(downloads.map((d) => [`${d.user_id}:${d.lesson_id}`, d.first_at]));
  const downloadable = new Set(lessons.filter((l) => l.downloadable).map((l) => l.id));

  for (const a of agents) {
    const board = buildBoard(
      lessons.map((l) => ({
        ...l,
        completed_at: done.get(`${a.id}:${l.id}`) ?? null,
        first_at: got.get(`${a.id}:${l.id}`) ?? null,
      })),
      sequential,
    );
    const unseen = unseenMissions(board, a.missions_seen_at).filter((m) => downloadable.has(m.id));
    const emailedAt = time(a.missions_emailed_at);
    const open = unseen.filter((m) => m.status === "ready" && time(m.publishedAt) > emailedAt);
    if (!unseen.length) continue;
    if (!open.length) {
      plan.notWaiting++;
      continue;
    }
    const rank = rankFor(boardStanding(board, kept.get(a.id) ?? []));
    plan.recipients.push({
      userId: a.id,
      email: a.email,
      codename: a.codename,
      missions: unseen.map((m) => ({
        number: pad2(m.number),
        title: m.title,
        level: tierOf(m.difficulty).name,
        points: m.points,
        opensAfter: m.status === "locked" && m.lockedBy !== null ? pad2(m.lockedBy) : null,
      })),
      newest: new Date(Math.max(...unseen.map((m) => time(m.publishedAt)))).toISOString(),
      points: rank.points,
      rank: rank.name,
      tier: open[0].difficulty,
    });
  }
  return plan;
}

export type AnnounceResult = {
  sent: number;
  failed: number;
  left: number; // agents still to email: press again (tomorrow, if the day's budget is the reason)
  reason: "done" | "budget" | "batch" | "busy";
};

/** Email every waiting agent that fits in today's budget (at most MAX_PER_RUN per press). */
export async function announceNewMissions(): Promise<AnnounceResult> {
  // One run at a time (two presses, or two admins): a lock that frees itself after 2 minutes.
  const lock = await q(
    `insert into app_settings (key, value) values ('announce_lock', now()::text)
     on conflict (key) do update set value = excluded.value
       where app_settings.value::timestamptz < now() - interval '2 minutes'
     returning 1`,
  );
  if (!lock.length) return { sent: 0, failed: 0, left: 0, reason: "busy" };
  try {
    const plan = await planAnnouncement();
    const room = await mailRoom("announce");
    const batch = plan.recipients.slice(0, Math.min(room, MAX_PER_RUN));
    const base = await siteUrl();
    const started = Date.now();
    let next = 0;
    let sent = 0;
    let failed = 0;

    const worker = async () => {
      while (next < batch.length && Date.now() - started < TIME_BUDGET_MS) {
        const r = batch[next++];
        const msg = newMissionsMessage({
          codename: r.codename,
          missions: r.missions,
          points: r.points,
          rank: r.rank,
          link: `${base}/dashboard?tier=${r.tier}`,
          settings: `${base}/account`,
        });
        const res = await deliver(r.email, msg.subject, msg.html);
        if (res.success) {
          sent++;
          await q(
            `update users set missions_emailed_at = greatest(coalesce(missions_emailed_at, $2::timestamptz), $2::timestamptz)
              where id = $1`,
            [r.userId, r.newest],
          );
        } else {
          failed++;
          console.error(`[email] new-missions email to user ${r.userId} failed: ${res.message}`);
        }
      }
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));

    // Still to email: not reached (budget, batch size, time) or failed. Past MAX_CANDIDATES there may be more.
    const left = plan.recipients.length - sent;
    const reason: AnnounceResult["reason"] =
      left === 0 && !plan.capped
        ? "done"
        : batch.length < Math.min(plan.recipients.length, MAX_PER_RUN)
          ? "budget"
          : "batch";
    await q(
      `insert into app_settings (key, value) values ('last_announcement', $1)
       on conflict (key) do update set value = excluded.value`,
      [JSON.stringify({ at: new Date().toISOString(), sent, failed, left })],
    );
    return { sent, failed, left, reason };
  } finally {
    await q("delete from app_settings where key = 'announce_lock'");
  }
}

/** The last press, for the Admin page. */
export async function lastAnnouncement(): Promise<{ at: string; sent: number; failed: number; left: number } | null> {
  const rows = await q<{ value: string }>("select value from app_settings where key = 'last_announcement'");
  try {
    return rows[0] ? JSON.parse(rows[0].value) : null;
  } catch {
    return null;
  }
}
