import { requireAdmin } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import { pad2, rankFor, sequentialUnlock } from "@/lib/progress.ts";
import { TIERS, pointsSql, tierOf } from "@/lib/difficulty.ts";
import { emailStats, mailRoom } from "@/lib/accountEmail.ts";
import { MAX_PER_RUN, lastAnnouncement, planAnnouncement } from "@/lib/announce.ts";
import { setDifficulty, setPublished, setSequential } from "@/app/actions/admin.ts";
import { AnnounceForm, DeleteLessonForm, GeneratorPanel, ResetPasswordForm, UploadPanel } from "@/components/AdminForms.tsx";
import { setHandlerEnabled } from "@/app/actions/handler.ts";
import { handlerConfigured } from "@/lib/handler/llm.ts";
import { emailConfigured } from "@/lib/email.ts";
import { dailyLimit, handlerEnabled } from "@/lib/handler/store.ts";
import { Markdown } from "@/components/Markdown.tsx";

export const metadata = { title: "Admin | PIA Agent Portal" };

const fmt = (d: string | null) =>
  d ? new Date(d).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "never";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

const PAGE_SIZE = 50;

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ q?: string; page?: string }> }) {
  await requireAdmin();
  const sp = await searchParams;
  const search = (sp.q ?? "").trim().slice(0, 100);
  const page = Math.max(1, Math.floor(Number(sp.page) || 1));
  const like = `%${search.replace(/[\\%_]/g, (c) => "\\" + c)}%`;
  const [lessons, agents, agentCount, generators, sequential] = await Promise.all([
    q<{
      slug: string; number: number; title: string; topic: string; published: boolean; difficulty: string;
      file_count: number; total_bytes: number; updated_at: string; published_at: string | null; downloads: number;
      completions: number;
    }>(
      `select l.slug, l.number, l.title, l.topic, l.published, l.difficulty, l.file_count, l.total_bytes, l.updated_at,
              l.published_at,
              (select count(*)::int from downloads d where d.lesson_id = l.id) as downloads,
              (select count(*)::int from completions c where c.lesson_id = l.id) as completions
         from lessons l order by l.number, l.slug`,
    ),
    // One page of agents at a time, so the page stays fast with any number of students.
    q<{
      id: number; codename: string; email: string; agent_id: string; created_at: string;
      last_seen_at: string | null; done: number; points: number; followers: number; last_mission: number | null;
      verified: boolean;
    }>(
      `select u.id, u.codename, u.email, u.agent_id, u.created_at, u.last_seen_at,
              (u.email_verified_at is not null) as verified,
              (select count(*)::int from completions c where c.user_id = u.id) as done,
              (select coalesce(sum(${pointsSql("l")}), 0)::int
                 from completions c join lessons l on l.id = c.lesson_id where c.user_id = u.id) as points,
              (select count(*)::int from follows f where f.followee_id = u.id) as followers,
              (select max(l.number) from completions c join lessons l on l.id = c.lesson_id where c.user_id = u.id) as last_mission
         from users u
        where $1 = '' or u.codename ilike $2 or u.email ilike $2 or u.agent_id ilike $2
        order by u.created_at desc
        limit ${PAGE_SIZE} offset $3`,
      [search, like, (page - 1) * PAGE_SIZE],
    ),
    q<{ n: number }>(
      `select count(*)::int as n from users u
        where $1 = '' or u.codename ilike $2 or u.email ilike $2 or u.agent_id ilike $2`,
      [search, like],
    ),
    q<{ slug: string; versions: number[]; newest_at: string }>(
      `select slug, array_agg(version order by version desc) as versions, max(created_at) as newest_at
         from lesson_generators group by slug`,
    ),
    sequentialUnlock(),
  ]);
  const totalAgents = agentCount[0]?.n ?? 0;
  const pages = Math.max(1, Math.ceil(totalAgents / PAGE_SIZE));
  const genBySlug = new Map(generators.map((g) => [g.slug, g]));
  const orphanGenerators = generators.filter((g) => !lessons.some((l) => l.slug === g.slug));
  const pageLink = (p: number) => `/admin?${new URLSearchParams({ ...(search ? { q: search } : {}), page: String(p) })}#agents`;
  const emailOn = emailConfigured();
  const [handlerOn, chats, chatStats, mail, announce, announceRoom, lastAnnounce] = await Promise.all([
    handlerEnabled(),
    q<{
      id: number; content: string; focus: string; created_at: string; codename: string;
      number: number | null; reply: string | null; flagged: boolean | null;
    }>(
      `select m.id, m.content, m.focus, m.created_at, u.codename, l.number, a.content as reply, a.flagged
         from chat_messages m
         join users u on u.id = m.user_id
         left join lessons l on l.id = m.lesson_id
         left join chat_messages a on a.reply_to = m.id
        where m.role = 'user'
        order by m.id desc limit 30`,
    ),
    q<{ today: number; total: number; flagged: number }>(
      `select count(*) filter (where role = 'user' and created_at > now() - interval '24 hours')::int as today,
              count(*) filter (where role = 'user')::int as total,
              count(*) filter (where role = 'assistant' and flagged)::int as flagged
         from chat_messages`,
    ),
    emailStats(),
    emailOn ? planAnnouncement() : null,
    emailOn ? mailRoom("announce") : 0,
    emailOn ? lastAnnouncement() : null,
  ]);
  const keySet = handlerConfigured();
  const published = lessons.filter((l) => l.published).length;

  return (
    <div className="wrap">
      <div style={{ marginTop: 36 }}>
        <div className="eyebrow">Instructor</div>
        <h1 style={{ fontSize: 36, marginTop: 8 }}>Mission control</h1>
        <p className="muted">
          {lessons.length} lessons ({published} published) / {totalAgents} {totalAgents === 1 ? "agent" : "agents"} enlisted
        </p>
      </div>

      <section className="section">
        <div className="section-head"><h2>Upload lessons</h2></div>
        <div className="panel"><UploadPanel /></div>
      </section>

      <section className="section">
        <div className="section-head"><h2>Answer generators</h2></div>
        <div className="panel">
          <p className="muted small" style={{ marginTop: 0 }}>
            Every student gets their own values. A lesson&apos;s generator makes them, and works out the right answers,
            so it stays here and is never downloaded. A lesson can&apos;t be downloaded until its generator is uploaded.
          </p>
          <GeneratorPanel />
          {orphanGenerators.length > 0 && (
            <p className="small muted" style={{ marginBottom: 0 }}>
              Generators without an uploaded lesson: {orphanGenerators.map((g) => g.slug).join(", ")}
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head"><h2>Lessons</h2></div>
        <div className="panel table-wrap">
          {lessons.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>No lessons yet. Upload one above.</p>
          ) : (
            <table>
              <thead>
                <tr><th>#</th><th>Mission and level</th><th>Files</th><th>Values</th><th>Downloads</th><th>Completed</th><th>Status</th><th /></tr>
              </thead>
              <tbody>
                {lessons.map((l) => {
                  const gen = genBySlug.get(l.slug);
                  return (
                  <tr key={l.slug}>
                    <td className="mono">{pad2(l.number)}</td>
                    <td>
                      {l.title}
                      <span className="sub">
                        {l.slug} / updated {fmt(l.updated_at)}
                        {l.published_at && ` / live since ${fmt(l.published_at)}`}
                      </span>
                      {/* keyed on the saved level: React resets a form after its action, and would show the old one */}
                      <form key={`${l.slug}-${l.difficulty}`} action={setDifficulty} className="level-form">
                        <input type="hidden" name="slug" value={l.slug} />
                        <select name="difficulty" defaultValue={tierOf(l.difficulty).key} aria-label={`Level of ${l.slug}`}>
                          {TIERS.map((t) => (
                            <option key={t.key} value={t.key}>{t.name} ({t.points})</option>
                          ))}
                        </select>
                        <button className="btn btn-small">Set level</button>
                      </form>
                    </td>
                    <td className="mono nowrap">{l.file_count} / {Math.round(l.total_bytes / 1024)} KB</td>
                    <td className="mono">
                      {gen ? `v${gen.versions[0]}` : <span className="msg-tag warn">missing</span>}
                      {gen && gen.versions.length > 1 && <span className="sub">older: v{gen.versions.slice(1).join(", v")}</span>}
                    </td>
                    <td className="mono">{l.downloads}</td>
                    <td className="mono">{l.completions}</td>
                    <td>
                      <form action={setPublished}>
                        <input type="hidden" name="slug" value={l.slug} />
                        <input type="hidden" name="published" value={String(!l.published)} />
                        <button className="btn btn-small">{l.published ? "Published: hide" : "Hidden: publish"}</button>
                      </form>
                    </td>
                    <td>
                      <div className="row-actions">
                        <a className="btn btn-small" href={`/api/lessons/${l.slug}/download`}>Download</a>
                        <a className="btn btn-small" href={`/guide/${l.slug}`}>Guide</a>
                        <DeleteLessonForm slug={l.slug} />
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {announce && (
        <section className="section" id="announce">
          <div className="section-head"><h2>Announce new missions</h2></div>
          <div className="panel">
            <p className="muted small" style={{ marginTop: 0 }}>
              Agents see a NEW tag and a banner on their dashboard on their own. This button emails the ones who
              haven&apos;t been back since: one email each, listing the new missions with their levels. It only goes to
              agents with a confirmed email who are waiting for one of them (it&apos;s open to them now) and haven&apos;t
              turned these emails off. Anyone who has seen them on the site, or already had an email about them, is
              skipped, so pressing it again a day later only reaches new people.
            </p>
            {announce.recent.length === 0 ? (
              <p className="small" style={{ margin: "0 0 12px" }}>No mission has gone live in the last 30 days.</p>
            ) : (
              <ul className="announce-list small">
                {announce.recent.map((m) => (
                  <li key={m.slug}>
                    <b className="mono">{pad2(m.number)}</b> {m.title}{" "}
                    <span className="muted">
                      / {m.level} / live since {fmt(m.publishedAt)}
                    </span>
                    {!m.downloadable && <span className="msg-tag warn">no generator: not announced</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="small" style={{ margin: "0 0 4px" }}>
              <b>{plural(announce.recipients.length, "agent")}</b> would get an email now
              {announce.recipients.length > 0 &&
                `: ${announce.recipients.slice(0, 12).map((r) => r.codename).join(", ")}${
                  announce.recipients.length > 12 ? ` and ${announce.recipients.length - 12} more` : ""
                }`}
              .
              {announce.notWaiting > 0 &&
                ` ${announce.notWaiting} more ${announce.notWaiting === 1 ? "agent hasn't" : "agents haven't"} seen the ` +
                  "new missions yet but they're still working through earlier ones in that level, so no email."}
              {announce.capped && " (Only the first 5,000 agents were checked: press again for the rest.)"}
            </p>
            <p className="muted small" style={{ margin: "0 0 12px" }}>
              Room today for {announceRoom} announcement email{announceRoom === 1 ? "" : "s"} (they stop when 40% of the
              day&apos;s budget is left; at most {MAX_PER_RUN} per press).
              {lastAnnounce &&
                ` Last press: ${fmt(lastAnnounce.at)}, ${plural(lastAnnounce.sent, "email")} sent` +
                  `${lastAnnounce.failed ? `, ${lastAnnounce.failed} failed` : ""}${lastAnnounce.left ? `, ${lastAnnounce.left} left` : ""}.`}
            </p>
            <AnnounceForm count={announce.recipients.length} room={Math.min(announceRoom, MAX_PER_RUN)} />
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head"><h2>Settings</h2></div>
        <div className="panel settings-row">
          <div>
            <h3>Unlock missions in order</h3>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              {sequential
                ? "On: inside each level, a student must log a mission's debrief code before the next one opens. " +
                  "The first mission of every level is always open."
                : "Off: every published mission is open to everyone."}
            </p>
          </div>
          <form action={setSequential}>
            <input type="hidden" name="value" value={String(!sequential)} />
            <button className="btn">{sequential ? "Turn off" : "Turn on"}</button>
          </form>
        </div>
      </section>

      {emailOn && (
        <section className="section">
          <div className="section-head"><h2>Email</h2></div>
          <div className="panel">
            <h3>
              {mail.sent} of {mail.limit} emails in the last 24 hours
            </h3>
            <div className="bar" style={{ margin: "10px 0" }} aria-hidden="true">
              <span style={{ width: `${Math.min(100, Math.round((mail.sent / mail.limit) * 100))}%` }} />
            </div>
            <p className="muted small" style={{ margin: 0 }}>
              Confirm and password links always go. Welcome emails and your new-agent notices stop when 10% of the
              day is left, follow emails at 30% (and at most 20 per promotion), new-mission announcements at 40%, so
              links never run out.
              {(mail.skippedNotices > 0 || mail.skippedFollows > 0) &&
                ` Held back today: ${plural(mail.skippedNotices, "notice")}, ${plural(mail.skippedFollows, "follow email")}.`}
              {" "}Set <code>EMAIL_DAILY_LIMIT</code> to change the limit (about 100 a day on a personal Gmail).
            </p>
          </div>
        </section>
      )}

      <section className="section">
        <div className="section-head"><h2>Handler (chatbot)</h2></div>
        <div className="panel settings-row">
          <div>
            <h3>{!keySet ? "Not set up" : handlerOn ? "On duty" : "Off duty"}</h3>
            <p className="muted small" style={{ margin: "6px 0 0" }}>
              {!keySet
                ? "Set OPENROUTER_API_KEY in Vercel (see the README) and redeploy to switch the handler on."
                : handlerOn
                  ? `Students can ask for hints (up to ${dailyLimit()} questions a day each). It never gives answers.`
                  : "Students can't use it right now. You still can, to test it."}
              {" "}{plural(chatStats[0]?.today ?? 0, "question")} in the last 24 hours, {chatStats[0]?.total ?? 0} in all
              {chatStats[0]?.flagged ? `, ${chatStats[0].flagged} with an answer blanked out` : ""}.
            </p>
          </div>
          <form action={setHandlerEnabled}>
            <input type="hidden" name="value" value={String(!handlerOn)} />
            <button className="btn">{handlerOn ? "Switch off" : "Switch on"}</button>
          </form>
        </div>
        {chats.length > 0 && (
          <div className="panel table-wrap" style={{ marginTop: 14 }}>
            <table>
              <thead>
                <tr><th>When</th><th>Agent</th><th>Question and reply</th></tr>
              </thead>
              <tbody>
                {chats.map((c) => (
                  <tr key={c.id}>
                    <td className="small">{fmt(c.created_at)}</td>
                    <td>
                      {c.codename}
                      <span className="sub">
                        {c.number !== null ? `mission ${pad2(c.number)}` : "mission removed"}
                        {c.focus ? ` / ${c.focus}` : ""}
                      </span>
                    </td>
                    <td className="chat-cell">
                      <div className="plain">{c.content.length > 400 ? c.content.slice(0, 400) + "..." : c.content}</div>
                      {c.reply && (
                        <details>
                          <summary>
                            Handler&apos;s reply{c.flagged ? <span className="msg-tag warn">answer blanked out</span> : null}
                          </summary>
                          <Markdown text={c.reply} />
                        </details>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="section" id="agents">
        <div className="section-head"><h2>Agents</h2></div>
        <form className="agent-search" action="/admin#agents">
          <input name="q" type="search" defaultValue={search} placeholder="Codename, email or agent ID" aria-label="Search agents" />
          <button className="btn btn-small btn-primary">Search</button>
          {search && <a className="btn btn-small" href="/admin#agents">Clear</a>}
        </form>
        <div className="panel table-wrap">
          {agents.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>{search ? "No agent matches that search." : "No one has signed up yet."}</p>
          ) : (
            <table>
              <thead>
                <tr><th>Agent</th><th>Progress</th><th>Joined</th><th>Last seen</th><th /></tr>
              </thead>
              <tbody>
                {agents.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <a href={`/agents/${a.agent_id}`}>{a.codename}</a>
                      <span className="sub">
                        {a.agent_id} / {a.email}
                        {emailOn && (a.verified ? " / confirmed" : " / not confirmed")}
                      </span>
                    </td>
                    <td>
                      {rankFor(a.points).name} / {a.points} pts
                      <span className="sub">
                        {a.done} of {published} missions / {plural(a.followers, "follower")}
                        {a.last_mission !== null && ` / furthest: ${pad2(a.last_mission)}`}
                      </span>
                    </td>
                    <td className="small">{fmt(a.created_at)}</td>
                    <td className="small">{fmt(a.last_seen_at)}</td>
                    <td><ResetPasswordForm userId={a.id} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {pages > 1 && (
            <nav className="pager" aria-label="Agent pages">
              {page > 1 && <a className="btn btn-small" href={pageLink(page - 1)}>Previous</a>}
              <span className="small muted">
                Page {page} of {pages} ({totalAgents} agents)
              </span>
              {page < pages && <a className="btn btn-small" href={pageLink(page + 1)}>Next</a>}
            </nav>
          )}
        </div>
      </section>
    </div>
  );
}
