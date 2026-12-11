// GET /api/lessons/<slug>/download -> this agent's own copy of the lesson as a zip: their values filled
// in (lib/variants), plus a conftest.py stamped for them (lib/debrief.ts). Nothing is stored but the
// download count, which is written after the response so the student doesn't wait for it.

import { after } from "next/server";
import { getCurrentUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import { zipLesson } from "@/lib/package.ts";
import { missionBoard } from "@/lib/progress.ts";
import { lessonBySlug, studentFiles } from "@/lib/variants/store.ts";

export async function GET(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.redirect(new URL("/login", request.url), 303);

  const { slug } = await ctx.params;
  const lesson = await lessonBySlug(slug);
  if (!lesson || (!lesson.published && !user.isAdmin)) {
    return new Response("Mission not found.", { status: 404 });
  }
  if (!user.isAdmin) {
    const mission = (await missionBoard(user.id)).find((m) => m.slug === slug);
    if (!mission || mission.status === "locked") {
      return new Response("This mission is still locked. Finish the one before it in the same level first.", { status: 403 });
    }
  }

  let built;
  try {
    built = await studentFiles(lesson, user.agent_id);
  } catch (e) {
    console.error(`[download] ${slug} for ${user.agent_id}:`, e);
    return new Response("This mission couldn't be prepared right now. Please tell your instructor.", { status: 500 });
  }
  if (!built) {
    return new Response("This mission isn't ready yet: the instructor still has to upload its values file.", {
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
