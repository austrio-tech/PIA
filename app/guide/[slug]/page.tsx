// /guide/<slug>: a mission's field guide (the lesson's guide.md). For signed-in agents, on missions they
// have unlocked. Every part is folded away behind "I'm stuck", so nobody reads ahead by accident.

import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth.ts";
import { missionBoard, pad2 } from "@/lib/progress.ts";
import { lessonBySlug } from "@/lib/variants/store.ts";
import { Markdown } from "@/components/Markdown.tsx";

export const metadata = { title: "Field guide | PIA Agent Portal" };

type Section = { title: string; body: string };

function splitGuide(text: string): { title: string | null; intro: string; sections: Section[] } {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let title: string | null = null;
  const intro: string[] = [];
  const sections: Section[] = [];
  let inFence = false;
  for (const line of lines) {
    if (/^\s*```/.test(line)) inFence = !inFence;
    const h1 = !inFence && line.match(/^#\s+(.+)$/);
    const h2 = !inFence && line.match(/^##\s+(.+)$/);
    if (h1 && title === null && !sections.length) title = h1[1].trim();
    else if (h2) sections.push({ title: h2[1].trim(), body: "" });
    else if (sections.length) sections[sections.length - 1].body += line + "\n";
    else intro.push(line);
  }
  return { title, intro: intro.join("\n"), sections };
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const user = await requireUser();
  const { slug } = await params;
  const lesson = await lessonBySlug(slug);
  if (!lesson || (!lesson.published && !user.isAdmin)) notFound();
  if (!user.isAdmin) {
    const mission = (await missionBoard(user.id)).find((m) => m.slug === slug);
    if (!mission || mission.status === "locked") {
      return (
        <div className="wrap narrow">
          <h1 style={{ marginTop: 40 }}>Classified</h1>
          <p className="muted">This mission is still locked. Finish the one before it in the same level first.</p>
          <a className="btn" href="/dashboard">Back to the dashboard</a>
        </div>
      );
    }
  }

  const raw = lesson.files["guide.md"];
  const guide = raw ? splitGuide(new TextDecoder().decode(raw)) : null;

  return (
    <div className="wrap guide">
      <div style={{ marginTop: 36 }}>
        <div className="eyebrow">Mission {pad2(lesson.number)} / field guide</div>
        <h1 style={{ fontSize: 34, marginTop: 8 }}>{guide?.title?.replace(/^Field guide:\s*/i, "") ?? lesson.title}</h1>
      </div>
      {!guide ? (
        <p className="muted">There&apos;s no field guide for this mission yet. Ask the Handler instead.</p>
      ) : (
        <>
          <Markdown text={guide.intro} />
          <div className="guide-parts">
            {guide.sections.map((s) => (
              <details key={s.title} className="guide-part">
                <summary>
                  <span className="guide-part-title">{s.title}</span>
                  <span className="guide-part-hint">I&apos;m stuck: show me</span>
                </summary>
                <div className="guide-part-body">
                  <Markdown text={s.body} />
                </div>
              </details>
            ))}
          </div>
        </>
      )}
      <div className="guide-foot">
        <a className="btn" href="/dashboard">Back to the dashboard</a>
        <a className="btn" href={`/handler?mission=${encodeURIComponent(lesson.slug)}`}>Ask the Handler</a>
      </div>
    </div>
  );
}
