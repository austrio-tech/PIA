// GET /api/lessons/<slug>/download -> this agent's own copy of the lesson as a zip: their values filled
// in (lib/variants), plus a conftest.py stamped for them (lib/debrief.ts). Nothing is stored but the
// download count, which is written after the response so the student doesn't wait for it.

import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import { zipLesson } from "@/lib/package.ts";
import { missionBoard } from "@/lib/progress.ts";
import { lessonBySlug, studentFiles } from "@/lib/variants/store.ts";
import { getI18n } from "@/lib/i18n/server.ts";

export async function GET(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.redirect(new URL("/login", request.url), 303);

  const m = (await getI18n()).t.download;
  const { slug } = await ctx.params;
  const lesson = await lessonBySlug(slug);
  if (!lesson || (!lesson.published && !user.isAdmin)) {
    return new Response(m.notFound, { status: 404 });
  }
  if (!user.isAdmin) {
    const mission = (await missionBoard(user.id)).find((b) => b.slug === slug);
    if (!mission || mission.status === "locked") {
      return new Response(m.locked, { status: 403 });
    }
  }

  let built;
  try {
    built = await studentFiles(lesson, user.agent_id);
  } catch (e) {
    console.error(`[download] ${slug} for ${user.agent_id}:`, e);
    return new Response(m.failed, { status: 500 });
  }
  if (!built) {
    return new Response(m.notReady, {
      status: 409,
    });
  }

  const zip = zipLesson({
    slug: lesson.slug,
    number: lesson.number,
    files: built.files,
    agentId: user.agent_id,
    codename: user.codename,
    needed: Object.keys(built.answers),
  });

  after(() =>
    q(
      `insert into downloads (user_id, lesson_id) values ($1, $2)
       on conflict (user_id, lesson_id) do update set last_at = now(), times = downloads.times + 1`,
      [user.id, lesson.id],
    ).catch((e) => console.error("[download] couldn't record the download:", e)),
  );

  return new Response(zip as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${lesson.slug}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
