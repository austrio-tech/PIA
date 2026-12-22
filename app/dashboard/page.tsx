import Link from "next/link";
import { requireUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import {
  boardStanding,
  isNewMission,
  missionBoard,
  pad2,
  keptRanks,
  rankFor,
  tierProgress,
  unseenMissions,
  type Mission,
} from "@/lib/progress.ts";
import { isTier, tierOf, type TierKey } from "@/lib/difficulty.ts";
import { followerCount } from "@/lib/follows.ts";
import { DebriefForm } from "@/components/DebriefForm.tsx";
import { ResendVerification } from "@/components/AuthForms.tsx";
import { SeenMark } from "@/components/SeenMark.tsx";
import { emailConfigured } from "@/lib/email.ts";

export const metadata = { title: "Missions | PIA Agent Portal" };

const fmtDate = (d: string | null) =>
  d ? new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

function StatusChip({ m }: { m: Mission }) {
  if (m.status === "complete") return <span className="chip ok">Completed {fmtDate(m.completedAt)}</span>;
  if (m.status === "active") return <span className="chip amb">In progress</span>;
  if (m.status === "ready") return <span className="chip amb">Ready</span>;
  return <span className="chip">Locked</span>;
}

/** The level tab to open when none is picked: where a mission is in progress, else the first level with work left. */
function defaultTier(board: Mission[]): TierKey {
  const active = board.find((m) => m.status === "active");
  if (active) return active.difficulty;
  const open = board.find((m) => m.status !== "complete");
  return open?.difficulty ?? "beginner";
}

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; password?: string; tier?: string }>;
}) {
  const user = await requireUser();
  const notice = await searchParams;
  const askToConfirm = emailConfigured() && !user.emailVerified;
  const [board, followers, seen, kept] = await Promise.all([
    missionBoard(user.id, user.isAdmin),
    followerCount(user.id),
    q<{ missions_seen_at: string | Date }>("select missions_seen_at from users where id = $1", [user.id]),
    keptRanks([user.id]),
    // At most one write an hour per agent, not one per page view.
    q(
      `update users set last_seen_at = now()
        where id = $1 and (last_seen_at is null or last_seen_at < now() - interval '1 hour')`,
      [user.id],
    ),
  ]);
  const rank = rankFor(boardStanding(board, kept.get(user.id) ?? []));
  const points = rank.points;
  // New since the last visit (the banner; seeing it here means no email about them), and the NEW tags, which stay
  // on a mission for two weeks or until it's downloaded.
  const fresh = unseenMissions(board, seen[0]?.missions_seen_at ?? null);
  const freshIds = new Set(fresh.map((m) => m.id));
  const isNew = (m: Mission) => freshIds.has(m.id) || isNewMission(m, user.created_at);
  const newestFresh = fresh.reduce((a, m) => (m.publishedAt! > a ? m.publishedAt! : a), "");
  const tiers = tierProgress(board).map((t) => ({
    ...t,
    fresh: board.filter((m) => m.difficulty === t.key && isNew(m)).length,
  }));
  const tier = notice.tier && isTier(notice.tier) ? notice.tier : defaultTier(board);
  const missions = board.filter((m) => m.difficulty === tier);
  const doneAll = board.filter((m) => m.status === "complete").length;

  return (
    <div className="wrap">
      {notice.email === "confirmed" && (
        <p className="notice ok banner" role="status">
          Email confirmed.{user.isAdmin ? " The Admin page is open to you." : ""}
        </p>
      )}
      {notice.email === "link-expired" && !user.emailVerified && (
        <p className="notice error banner" role="alert">That confirmation link has expired or was already used. Send a new one below.</p>
      )}
      {notice.password === "reset" && (
        <p className="notice ok banner" role="status">Password changed. You&apos;re signed in, and signed out everywhere else.</p>
      )}
      {askToConfirm && (
        <div className="confirm-bar">
          <div>
            <b>{user.adminPending ? "Confirm your email to open the Admin page." : "Confirm your email."}</b>{" "}
            <span className="muted">
              We sent a link to {user.email}. It lets you reset your password yourself if you ever forget it.
            </span>
          </div>
          <ResendVerification />
        </div>
      )}
      {fresh.length > 0 && (
        <div className="new-bar" role="status">
          <div className="new-bar-head">
            <b>
              {fresh.length === 1 ? "A new mission" : `${fresh.length} new missions`} since your last visit
            </b>
          </div>
          <ul>
            {fresh.map((m) => (
              <li key={m.slug}>
                <Link href={`/dashboard?tier=${m.difficulty}#mission-${m.slug}`}>
                  Mission {pad2(m.number)}: {m.title}
                </Link>
                <span className="muted small">
                  {" "}{tierOf(m.difficulty).name} / {m.points} pts /{" "}
                  {m.status === "locked" ? `opens after mission ${pad2(m.lockedBy ?? 0)}` : "open now"}
                </span>
              </li>
            ))}
          </ul>
          <SeenMark upTo={newestFresh} />
        </div>
      )}
      <section className="dossier">
        <div>
          <div className="eyebrow">Agent dossier <span className="classified">Classified</span></div>
          <h1>{user.codename}</h1>
          <div className="idline">
            <span>AGENT NO. <b>{user.agent_id}</b></span>
            <span>ENLISTED <b>{fmtDate(user.created_at)}</b></span>
            <Link href="/agents" className="idlink">FOLLOWERS <b>{followers}</b></Link>
          </div>
        </div>
        <div className="rank">
          <div className="level">Clearance level {rank.level}</div>
          <div className="name">{rank.name}</div>
          <div
            className="bar"
            aria-label={rank.next ? `${points} of ${rank.next.at} points to ${rank.next.name}` : `${points} points, top rank`}
          >
            <span style={{ width: `${rank.pct}%` }} />
          </div>
          <div className="count">
            <b className="pts">{points} pts</b>
            {!rank.next
              ? " / top rank"
              : rank.next.missions.length
                ? ` / next: ${rank.next.name}`
                : ` / ${rank.next.pointsToGo} more to ${rank.next.name}`}
            {` / ${doneAll} mission${doneAll === 1 ? "" : "s"} done`}
          </div>
          {rank.next && rank.next.missions.length > 0 && (
            <ul className="needs" aria-label={`What ${rank.next.name} needs`}>
              <li className={rank.next.pointsToGo ? "" : "met"}>
                {rank.next.pointsToGo ? `${rank.next.pointsToGo} more points` : `${rank.next.at} points reached`}
              </li>
              {rank.next.missions.map((m) => (
                <li key={m.tier}>
                  {m.total ? `Every ${m.tier} mission: ${m.done} of ${m.total}` : `Every ${m.tier} mission (none live yet)`}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <details className="howto">
        <summary>How a mission works</summary>
        <ol>
          <li><b>Download</b> the mission and unzip it somewhere you can find it.</li>
          <li>Open a terminal <b>inside the mission folder</b> (the one with main.py in it).</li>
          <li>Read the briefing at the top of <code>main.py</code> and fill in the blanks (the <code>...</code>).</li>
          <li>Run <code>python main.py</code> to see your progress, and <code>python -m pytest -v</code> for hints.</li>
          <li>Stuck? Open the mission&apos;s <b>field guide</b> (one part at a time), or ask the handler.</li>
          <li>When every test passes, pytest prints your <b>debrief code</b> at the bottom. Enter it here.</li>
          <li>Your numbers and words are yours alone: other agents&apos; answers won&apos;t fit your mission.</li>
          <li>Downloading again gives you the same mission, fresh, so unzip it somewhere else or you may overwrite your work.</li>
        </ol>
      </details>

      <section className="section">
        <div className="section-head">
          <h2>Missions</h2>
          <span className="muted small">Start at any level. Harder missions are worth more points.</span>
        </div>

        <nav className="tiers" aria-label="Mission levels">
          {tiers.map((t) => (
            <Link
              key={t.key}
              href={`/dashboard?tier=${t.key}`}
              className={`tier${t.key === tier ? " on" : ""}${t.total === 0 ? " empty" : ""}${t.total > 0 && t.done === t.total ? " cleared" : ""}`}
              aria-current={t.key === tier ? "page" : undefined}
            >
              <span className="tier-name">
                {t.name}
                {t.fresh > 0 && <span className="tier-new">{t.fresh} new</span>}
              </span>
              <span className="tier-meta">{t.total === 0 ? "coming soon" : `${t.done} / ${t.total} done`}</span>
              <span className="tier-meta">{t.points} pts each</span>
            </Link>
          ))}
        </nav>

        {board.length === 0 ? (
          <div className="panel empty">
            No missions have been released yet. Check back soon, agent.
            {user.isAdmin && (
              <p><Link href="/admin">Upload your first lesson on the Admin page.</Link></p>
            )}
          </div>
        ) : missions.length === 0 ? (
          <div className="panel empty">
            No {tierOf(tier).name} missions yet. They&apos;re being written: pick another level for now.
          </div>
        ) : (
          <div className="missions">
            {missions.map((m) => (
              <article key={m.slug} id={`mission-${m.slug}`} className={`mission ${m.status}${isNew(m) ? " is-new" : ""}`}>
                {m.status === "complete" && <div className="stamp">DEBRIEFED</div>}
                <div className="num">
                  <small>MISSION</small>
                  {pad2(m.number)}
                </div>
                <div>
                  <h3>{m.title}</h3>
                  <div className="meta">
                    {isNew(m) && <span className="chip new">New</span>}
                    <span className="chip">{m.topic}</span>
                    <span className="chip amb">{m.points} pts</span>
                    <StatusChip m={m} />
                  </div>
                  {m.teaser && <p className="teaser">{m.teaser}</p>}
                  {m.status === "locked" ? (
                    <p className="muted small" style={{ margin: 0 }}>
                      Finish mission {pad2(m.lockedBy ?? 0)} (same level) to unlock this one.
                    </p>
                  ) : (
                    <div className="actions">
                      <a className={`btn ${m.status === "complete" ? "" : "btn-primary"}`}
                        href={`/api/lessons/${m.slug}/download`}>
                        {m.downloadedAt ? "Download again" : "Download mission"}
                      </a>
                      <Link className="btn" href={`/guide/${m.slug}`}>Field guide</Link>
                      {m.status !== "complete" && (
                        <Link className="btn" href={`/handler?mission=${m.slug}`}>Ask the handler</Link>
                      )}
                      <DebriefForm slug={m.slug} number={pad2(m.number)} done={m.status === "complete"} />
                    </div>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
