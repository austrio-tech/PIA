import Link from "next/link";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import {
  boardStanding,
  missionBoard,
  pad2,
  keptRanks,
  rankFor,
  tierProgress,
  unseenMissions,
  untouched,
  type Mission,
} from "@/lib/progress.ts";
import { isTier, type TierKey } from "@/lib/difficulty.ts";
import { followerCount } from "@/lib/follows.ts";
import { DebriefForm } from "@/components/DebriefForm.tsx";
import { ResendVerification } from "@/components/AuthForms.tsx";
import { SeenMark } from "@/components/SeenMark.tsx";
import { NEW_COOKIE, readNewTags } from "@/lib/newTags.ts";
import { emailConfigured } from "@/lib/email.ts";
import { levelFor } from "@/lib/game/levels.ts";
import { arabicBriefings, fillTeaser } from "@/lib/variants/store.ts";
import { fmtDate, rankName, tierName, type Lang, type Messages } from "@/lib/i18n/index.ts";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";
import { Rich } from "@/components/Markdown.tsx";

export const generateMetadata = () => pageTitle("missions");

function StatusChip({ m, lang, t }: { m: Mission; lang: Lang; t: Messages }) {
  if (m.status === "complete") return <span className="chip ok">{t.dash.completed(fmtDate(lang, m.completedAt))}</span>;
  if (m.status === "active") return <span className="chip amb">{t.dash.inProgress}</span>;
  if (m.status === "ready") return <span className="chip amb">{t.dash.ready}</span>;
  return <span className="chip">{t.dash.locked}</span>;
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
  const [notice, { lang, t }] = await Promise.all([searchParams, getI18n()]);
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
  // New since the last visit (the banner; seeing it here means no email about them), and the NEW tags, which go away
  // 24 hours after the agent has seen the mission here, or when it's downloaded.
  const fresh = unseenMissions(board, seen[0]?.missions_seen_at ?? null);
  const freshIds = new Set(fresh.map((m) => m.id));
  const tags = readNewTags((await cookies()).get(NEW_COOKIE)?.value, user.agent_id);
  const isNew = (m: Mission) => freshIds.has(m.id) || (untouched(m) && tags.has(m.id));
  const newestFresh = fresh.reduce((a, m) => (m.publishedAt! > a ? m.publishedAt! : a), "");
  const tiers = tierProgress(board).map((l) => ({
    ...l,
    fresh: board.filter((m) => m.difficulty === l.key && isNew(m)).length,
  }));
  const tier = notice.tier && isTier(notice.tier) ? notice.tier : defaultTier(board);
  const missions = board.filter((m) => m.difficulty === tier);
  // Descriptions of the missions on screen: Arabic when the lesson has one, else the English one from main.py.
  const briefs = lang === "ar" ? await arabicBriefings() : null;
  const teasers = new Map(
    await Promise.all(
      missions.map(async (m) => [m.slug, briefs?.get(m.slug) ?? (await fillTeaser(m.slug, m.teaser, user.agent_id))] as const),
    ),
  );
  const next = rank.next;
  const doneAll = board.filter((m) => m.status === "complete").length;

  return (
    <div className="wrap">
      {notice.email === "confirmed" && (
        <p className="notice ok banner" role="status">
          {t.dash.emailConfirmed}{user.isAdmin ? ` ${t.dash.adminOpen}` : ""}
        </p>
      )}
      {notice.email === "link-expired" && !user.emailVerified && (
        <p className="notice error banner" role="alert">{t.dash.linkExpired}</p>
      )}
      {notice.password === "reset" && (
        <p className="notice ok banner" role="status">{t.dash.passwordReset}</p>
      )}
      {askToConfirm && (
        <div className="confirm-bar">
          <div>
            <b>{user.adminPending ? t.dash.confirmAdmin : t.dash.confirm}</b>{" "}
            <span className="muted">
              {t.dash.confirmText(user.email)}
            </span>
          </div>
          <ResendVerification />
        </div>
      )}
      {fresh.length > 0 && (
        <div className="new-bar" role="status">
          <div className="new-bar-head">
            <b>
              {t.dash.fresh(fresh.length)}
            </b>
          </div>
          <ul>
            {fresh.map((m) => (
              <li key={m.slug}>
                <Link href={`/dashboard?tier=${m.difficulty}#mission-${m.slug}`}>
                  {t.dash.missionLabel(pad2(m.number))} <bdi>{m.title}</bdi>
                </Link>
                <span className="muted small">
                  {" "}{tierName(t, m.difficulty)} / {t.common.pts(m.points)} /{" "}
                  {m.status === "locked" ? t.dash.opensAfter(pad2(m.lockedBy ?? 0)) : t.dash.openNow}
                </span>
              </li>
            ))}
          </ul>
          <SeenMark upTo={newestFresh} agentId={user.agent_id} ids={fresh.map((m) => m.id).join(",")} />
        </div>
      )}
      <section className="dossier">
        <div>
          <div className="eyebrow">{t.dash.eyebrow} <span className="classified">{t.dash.classified}</span></div>
          <h1><bdi>{user.codename}</bdi></h1>
          <div className="idline">
            <span>{t.common.agentNo} <b><bdi>{user.agent_id}</bdi></b></span>
            <span>{t.common.enlisted} <b>{fmtDate(lang, user.created_at)}</b></span>
            <Link href="/agents" className="idlink">{t.common.followers} <b>{followers}</b></Link>
          </div>
        </div>
        <div className="rank">
          <div className="level">{t.common.clearance(rank.level)}</div>
          <div className="name">{rankName(t, rank.name)}</div>
          <div
            className="bar"
            aria-label={next ? t.dash.barTo(points, next.at, rankName(t, next.name)) : t.dash.barTop(points)}
          >
            <span style={{ width: `${rank.pct}%` }} />
          </div>
          <div className="count">
            <b className="pts">{t.common.pts(points)}</b>
            {" / "}
            {!next
              ? t.dash.topRank
              : next.missions.length
                ? t.dash.next(rankName(t, next.name))
                : t.dash.moreTo(next.pointsToGo, rankName(t, next.name))}
            {` / ${t.common.missionsDone(doneAll)}`}
          </div>
          {next && next.missions.length > 0 && (
            <ul className="needs" aria-label={t.dash.needsLabel(rankName(t, next.name))}>
              <li className={next.pointsToGo ? "" : "met"}>
                {next.pointsToGo ? t.dash.morePoints(next.pointsToGo) : t.dash.pointsReached(next.at)}
              </li>
              {next.missions.map((m) => (
                <li key={m.key}>
                  {m.total ? t.dash.everyMission(tierName(t, m.key), m.done, m.total) : t.dash.everyMissionNone(tierName(t, m.key))}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <details className="howto">
        <summary>{t.dash.howTitle}</summary>
        <ol>
          {t.dash.how.map((step) => (
            <li key={step}><Rich text={step} /></li>
          ))}
        </ol>
      </details>

      <section className="section">
        <div className="section-head">
          <h2>{t.dash.missions}</h2>
          <span className="muted small">{t.dash.missionsLead}</span>
        </div>

        <nav className="tiers" aria-label={t.dash.levelsLabel}>
          {tiers.map((l) => (
            <Link
              key={l.key}
              href={`/dashboard?tier=${l.key}`}
              className={`tier${l.key === tier ? " on" : ""}${l.total === 0 ? " empty" : ""}${l.total > 0 && l.done === l.total ? " cleared" : ""}`}
              aria-current={l.key === tier ? "page" : undefined}
            >
              <span className="tier-name">
                {tierName(t, l.key)}
                {l.fresh > 0 && <span className="tier-new">{t.dash.nNew(l.fresh)}</span>}
              </span>
              <span className="tier-meta">{l.total === 0 ? t.dash.comingSoon : t.dash.doneOf(l.done, l.total)}</span>
              <span className="tier-meta">{t.dash.ptsEach(l.points)}</span>
            </Link>
          ))}
        </nav>

        {board.length === 0 ? (
          <div className="panel empty">
            {t.dash.none}
            {user.isAdmin && (
              <p><Link href="/admin">{t.dash.uploadFirst}</Link></p>
            )}
          </div>
        ) : missions.length === 0 ? (
          <div className="panel empty">
            {t.dash.noneInTier(tierName(t, tier))}
          </div>
        ) : (
          <div className="missions">
            {missions.map((m) => (
              <article key={m.slug} id={`mission-${m.slug}`} className={`mission ${m.status}${isNew(m) ? " is-new" : ""}`}>
                {m.status === "complete" && <div className="stamp">{t.dash.stamp}</div>}
                <div className="num">
                  <small>{t.dash.missionWord}</small>
                  {pad2(m.number)}
                </div>
                <div>
                  <h3><bdi>{m.title}</bdi></h3>
                  <div className="meta">
                    {isNew(m) && <span className="chip new">{t.dash.isNew}</span>}
                    <span className="chip"><bdi>{m.topic}</bdi></span>
                    <span className="chip amb">{t.common.pts(m.points)}</span>
                    <StatusChip m={m} lang={lang} t={t} />
                  </div>
                  {teasers.get(m.slug) && <p className="teaser" dir="auto">{teasers.get(m.slug)}</p>}
                  {m.status === "locked" ? (
                    <p className="muted small" style={{ margin: 0 }}>
                      {t.dash.finishFirst(pad2(m.lockedBy ?? 0))}
                    </p>
                  ) : (
                    <div className="actions">
                      <a className={`btn ${m.status === "complete" ? "" : "btn-primary"}`}
                        href={`/api/lessons/${m.slug}/download`}>
                        {m.downloadedAt ? t.dash.downloadAgain : t.dash.download}
                      </a>
                      {/* A normal link: the game needs a page of its own (see app/play) */}
                      {levelFor(m.slug) && <a className="btn btn-play" href={`/play/${m.slug}`} title={t.play.beta}>{t.play.button}</a>}
                      <Link className="btn" href={`/guide/${m.slug}`}>{t.dash.guide}</Link>
                      {m.status !== "complete" && (
                        <Link className="btn" href={`/handler?mission=${m.slug}`}>{t.dash.askHandler}</Link>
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
