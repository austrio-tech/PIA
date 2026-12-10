"use server";

import { revalidatePath } from "next/cache";
import { q, setSetting } from "@/lib/db.ts";
import { hashPassword, requireAdmin, tempPassword } from "@/lib/auth.ts";
import { expandZips, parseUpload, toBase64Map, type IncomingFile } from "@/lib/lessons.ts";
import type { FormState } from "./auth.ts";

export type UploadResult = {
  saved: { slug: string; title: string; isNew: boolean }[];
  errors: string[];
  ignored: string[];
};

function refresh() {
  revalidatePath("/admin");
  revalidatePath("/dashboard");
}

/** Called from the upload panel with folder files (file + path pairs) and/or .zip files. */
export async function uploadLessons(fd: FormData): Promise<UploadResult> {
  await requireAdmin();
  const publish = fd.get("publish") === "true";

  const files: IncomingFile[] = [];
  const blobs = fd.getAll("file").filter((f): f is File => f instanceof File);
  const paths = fd.getAll("path").map(String);
  for (let i = 0; i < blobs.length; i++) {
    files.push({ path: paths[i] || blobs[i].name, data: new Uint8Array(await blobs[i].arrayBuffer()) });
  }
  const zipFiles: IncomingFile[] = [];
  for (const z of fd.getAll("zip").filter((f): f is File => f instanceof File && f.size > 0)) {
    zipFiles.push({ path: z.name, data: new Uint8Array(await z.arrayBuffer()) });
  }
  const expanded = expandZips(zipFiles);
  const parsed = parseUpload([...files, ...expanded.files]);
  const result: UploadResult = { saved: [], errors: [...expanded.errors, ...parsed.errors], ignored: parsed.ignored };

  for (const l of parsed.lessons) {
    const rows = await q<{ inserted: boolean }>(
      `insert into lessons (slug, number, title, topic, teaser, published, files, file_count, total_bytes)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9)
       on conflict (slug) do update set
         number = excluded.number, title = excluded.title, topic = excluded.topic,
         teaser = excluded.teaser, files = excluded.files, file_count = excluded.file_count,
         total_bytes = excluded.total_bytes, updated_at = now(),
         published = lessons.published or excluded.published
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
      ],
    );
    result.saved.push({ slug: l.slug, title: l.title, isNew: Boolean(rows[0]?.inserted) });
  }
  refresh();
  return result;
}

export async function setPublished(fd: FormData): Promise<void> {
  await requireAdmin();
  await q("update lessons set published = $1 where slug = $2", [fd.get("published") === "true", String(fd.get("slug"))]);
  refresh();
}

export async function deleteLesson(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireAdmin();
  const slug = String(fd.get("slug") ?? "");
  if (String(fd.get("confirm") ?? "").trim() !== slug)
    return { error: `Type ${slug} to confirm. This also deletes every student's progress on it.` };
  await q("delete from lessons where slug = $1", [slug]);
  refresh();
  return { ok: `Deleted ${slug}.` };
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
