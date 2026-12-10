import Link from "next/link";
import { requireUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import { missionBoard, pad2, rankFor, type Mission } from "@/lib/progress.ts";
import { DebriefForm } from "@/components/DebriefForm.tsx";
import { ResendVerification } from "@/components/AuthForms.tsx";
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

export default async function Dashboard({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; password?: string }>;
}) {
  const user = await requireUser();
  const notice = await searchParams;
  const askToConfirm = emailConfigured() && !user.emailVerified;
  const [missions] = await Promise.all([
    missionBoard(user.id, user.isAdmin),
    // At most one write an hour per agent, not one per page view.
    q(
      `update users set last_seen_at = now()
        where id = $1 and (last_seen_at is null or last_seen_at < now() - interval '1 hour')`,
      [user.id],
    ),
  ]);
  const done = missions.filter((m) => m.status === "complete").length;
  const total = missions.length;
  const rank = rankFor(done);
  const pct = total ? Math.round((done / total) * 100) : 0;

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
      <section className="dossier">
        <div>
          <div className="eyebrow">Agent dossier <span className="classified">Classified</span></div>
          <h1>{user.codename}</h1>
          <div className="idline">
            <span>AGENT NO. <b>{user.agent_id}</b></span>
            <span>ENLISTED <b>{fmtDate(user.created_at)}</b></span>
          </div>
        </div>
        <div className="rank">
          <div className="level">Clearance level {rank.level}</div>
          <div className="name">{rank.name}</div>
          <div className="bar" aria-label={`${done} of ${total} missions complete`}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <div className="count">
            {done} of {total} missions complete
            {rank.next && ` / ${rank.next.missionsToGo} more to ${rank.next.name}`}
          </div>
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
          <span className="muted small">{pct}% of the field manual cleared</span>
        </div>

        {missions.length === 0 ? (
          <div className="panel empty">
            No missions have been released yet. Check back soon, agent.
            {user.isAdmin && (
              <p><Link href="/admin">Upload your first lesson on the Admin page.</Link></p>
            )}
          </div>
        ) : (
          <div className="missions">
            {missions.map((m) => (
              <article key={m.slug} className={`mission ${m.status}`}>
                {m.status === "complete" && <div className="stamp">DEBRIEFED</div>}
                <div className="num">
                  <small>MISSION</small>
                  {pad2(m.number)}
                </div>
                <div>
                  <h3>{m.title}</h3>
                  <div className="meta">
                    <span className="chip">{m.topic}</span>
                    <StatusChip m={m} />
                  </div>
                  {m.teaser && <p className="teaser">{m.teaser}</p>}
                  {m.status === "locked" ? (
                    <p className="muted small" style={{ margin: 0 }}>
                      Finish mission {pad2(m.lockedBy ?? 0)} to unlock this one.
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
