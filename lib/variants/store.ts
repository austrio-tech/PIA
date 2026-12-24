// Lessons and their generators, from the database, cached in memory for a minute per server instance
// (uploads are rare; downloads and debriefs are not). Nothing about a student's values is stored:
// it's rebuilt from the seed whenever it's needed.

import { createHash } from "node:crypto";
import { q } from "../db.ts";
import { debriefCode } from "../debrief.ts";
import { fromBase64Map, readArabicBrief } from "../lessons.ts";
import { answerProof, buildStudentLesson, placeholdersIn, renderText } from "./build.ts";
import { generatorInfo, makeVariant, seedWords, GeneratorError } from "./sandbox.ts";

const TTL_MS = 60_000;

export type StoredLesson = {
  id: number;
  slug: string;
  number: number;
  title: string;
  published: boolean;
  files: Record<string, Uint8Array>;
};
export type StoredGenerator = { slug: string; version: number; code: string; sample: string; created_at: string };

const lessonCache = new Map<string, { at: number; lesson: StoredLesson | null }>();
const generatorCache = new Map<string, { at: number; list: StoredGenerator[] }>();
let arabicBriefs: { at: number; briefs: Map<string, string> } | null = null;

export function forgetLesson(slug?: string) {
  if (slug) lessonCache.delete(slug);
  else lessonCache.clear();
  arabicBriefs = null;
}
export function forgetGenerators(slug?: string) {
  if (slug) generatorCache.delete(slug);
  else generatorCache.clear();
}

export async function lessonBySlug(slug: string): Promise<StoredLesson | null> {
  const hit = lessonCache.get(slug);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.lesson;
  const rows = await q<{ id: number; slug: string; number: number; title: string; published: boolean; files: unknown }>(
    "select id, slug, number, title, published, files from lessons where slug = $1",
    [slug],
  );
  const r = rows[0];
  const lesson = r
    ? {
        id: r.id,
        slug: r.slug,
        number: r.number,
        title: r.title,
        published: r.published,
        files: fromBase64Map((typeof r.files === "string" ? JSON.parse(r.files) : r.files) as Record<string, string>),
      }
    : null;
  lessonCache.set(slug, { at: Date.now(), lesson });
  return lesson;
}

/** Mission descriptions in Arabic, by slug, from the top of each guide.ar.md. Missions without one are left out. */
export async function arabicBriefings(): Promise<Map<string, string>> {
  if (arabicBriefs && Date.now() - arabicBriefs.at < TTL_MS) return arabicBriefs.briefs;
  // Files are stored as base64, so the first 4000 characters are the first 3000 bytes: enough for the opening.
  const rows = await q<{ slug: string; head: string | null }>(
    "select slug, left(files->>'guide.ar.md', 4000) as head from lessons where published",
  );
  const briefs = new Map<string, string>();
  for (const r of rows) {
    const brief = r.head && readArabicBrief(Buffer.from(r.head, "base64").toString("utf8"));
    if (brief) briefs.set(r.slug, brief);
  }
  arabicBriefs = { at: Date.now(), briefs };
  return briefs;
}

/** A description from main.py may name things that differ per agent ({{$sub_name}}): fill in this agent's own. */
export async function fillTeaser(slug: string, teaser: string, agentId: string): Promise<string> {
  if (!placeholdersIn(teaser).length) return teaser;
  try {
    const [newest] = await generatorsFor(slug);
    if (newest) {
      const { variant } = await makeVariant(newest.code, seedWords(slug, newest.version, agentId));
      return renderText(teaser, { data: variant.data, salt: "", checks: {}, sealed: null }, slug);
    }
  } catch (e) {
    console.error(`[variants] ${slug}: could not fill its description:`, e);
  }
  return ""; // no description is better than one with raw placeholders
}

/** Every stored version of a lesson's generator, newest first. */
export async function generatorsFor(slug: string): Promise<StoredGenerator[]> {
  const hit = generatorCache.get(slug);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.list;
  const list = await q<StoredGenerator>(
    "select slug, version, code, sample, created_at from lesson_generators where slug = $1 order by version desc",
    [slug],
  );
  generatorCache.set(slug, { at: Date.now(), list });
  return list;
}

/** The zip-ready files for one student, from the newest generator. null when the lesson has no generator yet. */
export async function studentFiles(lesson: StoredLesson, agentId: string) {
  const [newest] = await generatorsFor(lesson.slug);
  if (!newest) return null;
  return buildStudentLesson({ slug: lesson.slug, files: lesson.files, generator: newest, agentId });
}

/** The debrief code this agent's pytest prints, for every stored version of the lesson (newest first). */
export async function expectedCodes(slug: string, agentId: string): Promise<string[]> {
  const codes: string[] = [];
  for (const g of await generatorsFor(slug)) {
    try {
      const { variant } = await makeVariant(g.code, seedWords(slug, g.version, agentId));
      codes.push(debriefCode(agentId, slug, answerProof(variant.answers)));
    } catch (e) {
      console.error(`[variants] ${slug} v${g.version} failed for a debrief:`, e);
    }
  }
  return codes;
}

// ---------------------------------------------------------------- checking an upload

const SAMPLE_AGENTS = ["PIA-SMPL1", "PIA-SMPL2", "PIA-SMPL3", "PIA-SMPL4", "PIA-SMPL5"];
const TRIAL_RUNS = 20;

/** A fingerprint of what a generator makes for a few fixed agents: if it changes, students' values change. */
async function outputSample(slug: string, code: string, version: number): Promise<string> {
  const h = createHash("sha256");
  for (const agent of SAMPLE_AGENTS) h.update(JSON.stringify((await makeVariant(code, seedWords(slug, version, agent))).variant));
  return h.digest("hex");
}

export type GeneratorCheck = { slug: string; version: number; ok: boolean; message: string };

/** Try a generator before storing it: it must load, run for many students, and fill every placeholder of its lesson. */
export async function checkAndStoreGenerator(slug: string, code: string): Promise<GeneratorCheck> {
  let version = 0;
  try {
    const info = await generatorInfo(code);
    version = info.version;
    for (let i = 0; i < TRIAL_RUNS; i++) {
      const { info: again, variant } = await makeVariant(code, seedWords(slug, version, `PIA-TRY${i}`));
      if (again.picture && !variant.locks) throw new GeneratorError("it has a picture but make() returned no locks");
    }
    const lesson = await lessonBySlug(slug);
    let note = "";
    if (lesson) {
      // Render the real lesson once: every {{$...}} must be filled, or the upload stops here.
      await buildStudentLesson({ slug, files: lesson.files, generator: { version, code }, agentId: "PIA-TRY00" });
    } else {
      note = " The lesson itself isn't uploaded yet, so its placeholders were not checked.";
    }
    const sample = await outputSample(slug, code, version);
    const existing = (await generatorsFor(slug)).find((g) => g.version === version);
    if (existing && existing.sample !== sample) {
      return {
        slug,
        version,
        ok: false,
        message:
          `Refused: version ${version} is already uploaded, and this file gives students different values. ` +
          "Raise `version` in the file (students on the old version keep theirs) and upload again.",
      };
    }
    await q(
      `insert into lesson_generators (slug, version, code, sample) values ($1, $2, $3, $4)
       on conflict (slug, version) do update set code = excluded.code`,
      [slug, version, code, sample],
    );
    forgetGenerators(slug);
    return {
      slug,
      version,
      ok: true,
      message: existing ? `Version ${version} updated (same values for every student).${note}` : `Version ${version} added.${note}`,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { slug, version, ok: false, message: `Refused: ${msg}` };
  }
}

/** Placeholders a lesson uses that its newest generator doesn't provide (empty when fine, null when no generator). */
export async function missingPlaceholders(slug: string, files: Record<string, Uint8Array>): Promise<string[] | null> {
  const [newest] = await generatorsFor(slug);
  if (!newest) return null;
  const { variant, info } = await makeVariant(newest.code, seedWords(slug, newest.version, "PIA-TRY00"));
  const have = new Set([...Object.keys(variant.data), "_SALT", "_DATA", ...(info.picture ? ["SEALED"] : [])]);
  const missing = new Set<string>();
  const dec = new TextDecoder();
  for (const [path, bytes] of Object.entries(files)) {
    if (!/\.(py|txt)$/i.test(path)) continue;
    for (const p of placeholdersIn(dec.decode(bytes))) if (!have.has(p.name)) missing.add(`${path}: {{$${p.name}}}`);
  }
  return [...missing];
}
