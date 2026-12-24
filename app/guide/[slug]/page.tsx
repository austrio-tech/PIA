// /guide/<slug>: a mission's field guide (the lesson's guide.md, or guide.ar.md in Arabic
// when the lesson has one). For signed-in agents, on missions they
// have unlocked. Every part is folded away behind "I'm stuck", so nobody reads ahead by accident.

import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth.ts";
import { missionBoard, pad2 } from "@/lib/progress.ts";
import { lessonBySlug } from "@/lib/variants/store.ts";
import { splitGuide } from "@/lib/guide.ts";
import { Markdown } from "@/components/Markdown.tsx";
import { dirOf } from "@/lib/i18n/index.ts";
import { getI18n, pageTitle } from "@/lib/i18n/server.ts";

export const generateMetadata = () => pageTitle("guide");

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const { lang, t } = await getI18n();
  const { slug } = await params;
  const lesson = await lessonBySlug(slug);
  if (!lesson || (!lesson.published && !user.isAdmin)) notFound();
  if (!user.isAdmin) {
    const mission = (await missionBoard(user.id)).find((m) => m.slug === slug);
    if (!mission || mission.status === "locked") {
      return (
        <div className="wrap narrow">
          <h1 style={{ marginTop: 40 }}>{t.guide.lockedTitle}</h1>
          <p className="muted">{t.guide.locked}</p>
          <a className="btn" href="/dashboard">{t.common.backToDashboard}</a>
        </div>
      );
    }
  }

  const arabic = lang === "ar" ? lesson.files["guide.ar.md"] : undefined;
  const raw = arabic ?? lesson.files["guide.md"];
  const guideLang = arabic ? "ar" : "en";
  const dir = dirOf(guideLang);
  const guide = raw ? splitGuide(new TextDecoder().decode(raw)) : null;

  return (
    <div className="wrap guide">
      <div style={{ marginTop: 36 }}>
        <div className="eyebrow">{t.guide.eyebrow(pad2(lesson.number))}</div>
        <h1 style={{ fontSize: 34, marginTop: 8 }}><bdi>{guide?.title?.replace(/^(?:Field guide|الدليل الميداني):\s*/i, "") ?? lesson.title}</bdi></h1>
      </div>
      {!guide ? (
        <p className="muted">{t.guide.none}</p>
      ) : (
        <div lang={guideLang} dir={dir}>
          {lang === "ar" && !arabic && <p className="notice ok" lang="ar" dir="rtl">{t.guide.englishOnly}</p>}
          <Markdown text={guide.intro} dir={dir} />
          <div className="guide-parts">
            {guide.sections.map((s) => (
              <details key={s.title} className="guide-part">
                <summary>
                  <span className="guide-part-title">{s.title}</span>
                  <span className="guide-part-hint">{t.guide.stuck}</span>
                </summary>
                <div className="guide-part-body">
                  <Markdown text={s.body} dir={dir} />
                </div>
              </details>
            ))}
          </div>
        </div>
      )}
      <div className="guide-foot">
        <a className="btn" href="/dashboard">{t.common.backToDashboard}</a>
        <a className="btn" href={`/handler?mission=${encodeURIComponent(lesson.slug)}`}>{t.guide.askHandler}</a>
      </div>
    </div>
  );
}
