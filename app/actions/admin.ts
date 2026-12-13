"use server";

import { revalidatePath } from "next/cache";
import { q, setSetting } from "@/lib/db.ts";
import { hashPassword, requireAdmin, tempPassword } from "@/lib/auth.ts";
import { cleanPath, expandZips, parseUpload, toBase64Map, type IncomingFile } from "@/lib/lessons.ts";
import { checkAndStoreGenerator, forgetLesson, missingPlaceholders, type GeneratorCheck } from "@/lib/variants/store.ts";
import { DEFAULT_TIER, isTier } from "@/lib/difficulty.ts";
import { announceNewMissions } from "@/lib/announce.ts";
import { emailConfigured } from "@/lib/email.ts";
import type { FormState } from "./auth.ts";

export type UploadResult = {
  saved: { slug: string; title: string; isNew: boolean }[];
  errors: string[];
  warnings: string[];
  ignored: string[];
};

async function readUpload(fd: FormData): Promise<IncomingFile[]> {
  const files: IncomingFile[] = [];
  const blobs = fd.getAll("file").filter((f): f is File => f instanceof File);
  const paths = fd.getAll("path").map(String);
  for (let i = 0; i < blobs.length; i++) {
    files.push({ path: paths[i] || blobs[i].name, data: new Uint8Array(await blobs[i].arrayBuffer()) });
  }
  return files;
}

function refresh() {
  revalidatePath("/admin");
  revalidatePath("/dashboard");
}

/** Called from the upload panel with folder files (file + path pairs) and/or .zip files. */
export async function uploadLessons(fd: FormData): Promise<UploadResult> {
  await requireAdmin();
  const publish = fd.get("publish") === "true";

  const files = await readUpload(fd);
  const zipFiles: IncomingFile[] = [];
  for (const z of fd.getAll("zip").filter((f): f is File => f instanceof File && f.size > 0)) {
    zipFiles.push({ path: z.name, data: new Uint8Array(await z.arrayBuffer()) });
  }
  const expanded = expandZips(zipFiles);
  const parsed = parseUpload([...files, ...expanded.files]);
  const result: UploadResult = {
    saved: [],
    errors: [...expanded.errors, ...parsed.errors],
    warnings: [],
    ignored: parsed.ignored,
  };

  for (const l of parsed.lessons) {
    // Difficulty: a "Difficulty:" line in main.py sets it; without one, a new lesson is Beginner and an update
    // keeps whatever was chosen on this page. published_at is set once, the first time the lesson goes live, so
    // re-uploading a fix never makes it "new" again.
    const rows = await q<{ inserted: boolean }>(
      `insert into lessons (slug, number, title, topic, teaser, published, files, file_count, total_bytes, difficulty, published_at)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, coalesce($10, '${DEFAULT_TIER}'), case when $6 then now() end)
       on conflict (slug) do update set
         number = excluded.number, title = excluded.title, topic = excluded.topic,
         teaser = excluded.teaser, files = excluded.files, file_count = excluded.file_count,
         total_bytes = excluded.total_bytes, updated_at = now(),
         published = lessons.published or excluded.published,
         published_at = coalesce(lessons.published_at, case when excluded.published then now() end),
         difficulty = coalesce($10, lessons.difficulty)
       returning (xmax = 0) as inserted`,
      [
        l.slug,
        l.number,
        l.title,
        l.topic,
        l.teaser,
        publish,
        JSON.stringify(toBase64Map(l.files)),
        Object.keys(l.files).length,
        l.totalBytes,
        l.difficulty,
      ],
    );
    result.saved.push({ slug: l.slug, title: l.title, isNew: Boolean(rows[0]?.inserted) });
    forgetLesson(l.slug);
    try {
      const missing = await missingPlaceholders(l.slug, l.files);
      if (missing === null)
        result.warnings.push(`${l.slug}: no answer generator yet, so students can't download it. Upload its generator below.`);
      else if (missing.length)
        result.warnings.push(
          `${l.slug}: its generator doesn't provide ${missing.join(", ")}. Downloads fail until you upload the matching generator.`,
        );
    } catch (e) {
      result.warnings.push(`${l.slug}: its generator failed: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  refresh();
  return result;
}

export type GeneratorUploadResult = { checks: GeneratorCheck[]; ignored: string[] };

const GENERATOR_RE = /^(\d{2,3}_[A-Za-z0-9_]+)\.js$/;
const MAX_GENERATOR_BYTES = 200_000;

/** The answer generators (_instructor/generators/NN_<slug>.js): tried in the sandbox, then stored. Never served. */
export async function uploadGenerators(fd: FormData): Promise<GeneratorUploadResult> {
  await requireAdmin();
  const files = await readUpload(fd);
  const zipFiles: IncomingFile[] = [];
  for (const z of fd.getAll("zip").filter((f): f is File => f instanceof File && f.size > 0)) {
    zipFiles.push({ path: z.name, data: new Uint8Array(await z.arrayBuffer()) });
  }
  const all = [...files, ...expandZips(zipFiles).files];
  const out: GeneratorUploadResult = { checks: [], ignored: [] };
  for (const f of all) {
    const name = (cleanPath(f.path) ?? [f.path]).pop() ?? "";
    const m = name.match(GENERATOR_RE);
    if (!m || f.data.length > MAX_GENERATOR_BYTES) {
      out.ignored.push(f.path);
      continue;
    }
    out.checks.push(await checkAndStoreGenerator(m[1], new TextDecoder().decode(f.data)));
  }
  refresh();
  return out;
}

export async function setDifficulty(fd: FormData): Promise<void> {
  await requireAdmin();
  const level = String(fd.get("difficulty") ?? "");
  if (!isTier(level)) return;
  await q("update lessons set difficulty = $1 where slug = $2", [level, String(fd.get("slug"))]);
  forgetLesson(String(fd.get("slug")));
  refresh();
}

export async function setPublished(fd: FormData): Promise<void> {
  await requireAdmin();
  // The first time it goes live sets published_at (see uploadLessons); hiding and showing it again keeps that date.
  await q(
    `update lessons set published = $1, published_at = coalesce(published_at, case when $1 then now() end)
      where slug = $2`,
    [fd.get("published") === "true", String(fd.get("slug"))],
  );
  forgetLesson(String(fd.get("slug")));
  refresh();
}

export async function deleteLesson(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const slug = String(fd.get("slug") ?? "");
  if (String(fd.get("confirm") ?? "").trim() !== slug)
    return { error: `Type ${slug} to confirm. This also deletes every student's progress on it.` };
  await q("delete from lessons where slug = $1", [slug]);
  forgetLesson(slug);
  refresh();
  return { ok: `Deleted ${slug}.` };
}

/** "Announce new missions": one email per waiting agent who hasn't seen the new missions (see lib/announce.ts). */
export async function announceMissions(_prev: FormState): Promise<FormState> {
  await requireAdmin();
  if (!emailConfigured()) return { error: "Email isn't set up (GOOGLE_SCRIPT_URL / EMAIL_TOKEN)." };
  const r = await announceNewMissions();
  refresh();
  if (r.reason === "busy") return { error: "An announcement is already being sent. Wait a minute and refresh." };
  const sent = `Sent ${r.sent} email${r.sent === 1 ? "" : "s"}.`;
  const failed = r.failed ? ` ${r.failed} couldn't be sent (see the server log).` : "";
  if (r.reason === "done") return { ok: sent + failed };
  const left = ` ${r.left} agent${r.left === 1 ? "" : "s"} still to go:`;
  return r.reason === "budget"
    ? { ok: `${sent}${failed}${left} today's email budget is used up, so press again tomorrow.` }
    : { ok: `${sent}${failed}${left} press again to send the next batch.` };
}

export async function setSequential(fd: FormData): Promise<void> {
  await requireAdmin();
  await setSetting("sequential_unlock", fd.get("value") === "true" ? "true" : "false");
  refresh();
}

export async function resetPassword(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const id = Number(fd.get("userId"));
  const temp = tempPassword();
  const rows = await q<{ codename: string }>(
    "update users set password_hash = $1 where id = $2 returning codename",
    [await hashPassword(temp), id],
  );
  if (!rows[0]) return { error: "Agent not found." };
  await q("delete from sessions where user_id = $1", [id]);
  return { ok: `New password for ${rows[0].codename}: ${temp}  (give it to them; they can change it on the Account page)` };
}
