// /play/<slug>: a mission as a game, for the missions that have a level (lib/game/levels.ts). The agent gets exactly the
// files of their download (same values, same tests, same stamp); they run in their browser. Open it with a normal
// link (<a>), not <Link>: the browser must load it as a new page to get the headers in next.config.ts.

import { notFound } from "next/navigation";
import { after } from "next/server";
import { requireUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import { levelFor } from "@/lib/game/levels.ts";
import { splitGuide } from "@/lib/guide.ts";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";
import { lessonFolder } from "@/lib/package.ts";
import { missionBoard, pad2 } from "@/lib/progress.ts";
import { lessonBySlug, studentFiles } from "@/lib/variants/store.ts";
import { PlayMission } from "@/components/game/PlayMission.tsx";
import "./game.css";
import "./wrist.css";

export const generateMetadata = () => pageTitle("play");

export default async function PlayPage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const { lang, t } = await getI18n();
  const { slug } = await params;
  const lesson = levelFor(slug) && (await lessonBySlug(slug));
  if (!lesson || (!lesson.published && !user.isAdmin)) notFound();

  const refuse = (text: string) => (
    <div className="wrap narrow">
      <h1 style={{ marginTop: 40 }}>{t.guide.lockedTitle}</h1>
      <p className="muted">{text}</p>
      <a className="btn" href="/dashboard">{t.common.backToDashboard}</a>
    </div>
  );
  if (!user.isAdmin) {
    const mission = (await missionBoard(user.id)).find((m) => m.slug === slug);
    if (!mission || mission.status === "locked") return refuse(t.download.locked);
  }
  let built;
  try {
    built = await studentFiles(lesson, user.agent_id);
  } catch (e) {
    console.error(`[play] ${slug} for ${user.agent_id}:`, e);
    return refuse(t.download.failed);
  }
  if (!built) return refuse(t.download.notReady);

  // Playing counts as starting the mission, like a download.
  after(() =>
    q("insert into downloads (user_id, lesson_id) values ($1, $2) on conflict (user_id, lesson_id) do nothing", [user.id, lesson.id]).catch(
      (e) => console.error("[play] couldn't record the start:", e),
    ),
  );

  const folder = lessonFolder({
    slug, number: lesson.number, files: built.files, agentId: user.agent_id, codename: user.codename, needed: Object.keys(built.answers),
  });
  const text = (b: Uint8Array) => new TextDecoder().decode(b).replace(/\r\n/g, "\n");
  const files = Object.fromEntries(Object.entries(folder).filter(([f]) => /^[\w.-]+\.py$/.test(f)).map(([f, b]) => [f, text(b)]));
  const arabic = lang === "ar" ? lesson.files["guide.ar.md"] : undefined;
  const raw = arabic ?? lesson.files["guide.md"];
  const sections = raw ? splitGuide(text(raw)).sections : [];
  const step0 = sections.length - levelFor(slug)!.terminals.length; // a step 0 comes first, and belongs to terminal 1
  const guide = sections.map((s, i) => ({ lock: Math.max(1, i + 1 - step0), title: s.title, body: s.body }));

  return (
    <PlayMission
      slug={slug}
      number={pad2(lesson.number)}
      title={lesson.title}
      agentId={user.agent_id}
      files={files}
      guide={guide}
      guideLang={arabic ? "ar" : "en"}
    />
  );
}
