// GET /api/lessons/<slug>/download -> the lesson folder as a zip, with a
// conftest.py stamped for the signed-in agent (see lib/debrief.ts).

import { getCurrentUser } from "@/lib/auth.ts";
import { q } from "@/lib/db.ts";
import { fromBase64Map } from "@/lib/lessons.ts";
import { buildLessonZip } from "@/lib/package.ts";
import { missionBoard } from "@/lib/progress.ts";

export async function GET(request: Request, ctx: { params: Promise<{ slug: string }> }) {
  const user = await getCurrentUser();
  if (!user) return Response.redirect(new URL("/login", request.url), 303);

  const { slug } = await ctx.params;
  const rows = await q<{ id: number; slug: string; number: number; published: boolean; files: unknown }>(
    "select id, slug, number, published, files from lessons where slug = $1",
    [slug],
  );
  const lesson = rows[0];
  if (!lesson || (!lesson.published && !user.isAdmin)) {
    return new Response("Mission not found.", { status: 404 });
  }
  if (!user.isAdmin) {
    const mission = (await missionBoard(user.id)).find((m) => m.slug === slug);
    if (!mission || mission.status === "locked") {
      return new Response("This mission is still locked. Finish the one before it first.", { status: 403 });
    }
  }

  const stored = (typeof lesson.files === "string" ? JSON.parse(lesson.files) : lesson.files) as Record<string, string>;
  const zip = buildLessonZip({
    slug: lesson.slug,
    number: lesson.number,
    files: fromBase64Map(stored),
    agentId: user.agent_id,
    codename: user.codename,
  });

  await q(
    `insert into downloads (user_id, lesson_id) values ($1, $2)
     on conflict (user_id, lesson_id) do update set last_at = now(), times = downloads.times + 1`,
    [user.id, lesson.id],
  );

  return new Response(zip as Uint8Array<ArrayBuffer>, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${lesson.slug}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
