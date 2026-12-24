// Turning an upload (a lesson folder, the whole lessons/ folder, or a .zip of
// either) into lessons ready to store. Pure functions: no database, no Next.

import { unzipSync } from "fflate";
import { parseTier, type TierKey } from "./difficulty.ts";

export type IncomingFile = { path: string; data: Uint8Array };

export type ParsedLesson = {
  slug: string;
  number: number;
  title: string;
  topic: string;
  teaser: string;
  difficulty: TierKey | null; // from an optional "Difficulty: Easy" line in main.py; null = keep / Beginner
  files: Record<string, Uint8Array>; // path inside the lesson folder -> bytes
  totalBytes: number;
};

export type ParseResult = {
  lessons: ParsedLesson[];
  errors: string[]; // lesson-level problems; those lessons are not stored
  ignored: string[]; // files left out on purpose (caches, stray files)
};

const LESSON_RE = /^(\d{2,3})_[A-Za-z0-9_]+$/;
const REQUIRED = ["main.py", "test_main.py", "mission_control.py"];
const JUNK_DIRS = new Set(["__pycache__", ".pytest_cache", ".git", ".venv", "venv", "__MACOSX", ".idea", ".vscode"]);
const JUNK_FILES = new Set([".DS_Store", "Thumbs.db", "desktop.ini"]);
const FORBIDDEN_SEGMENTS = new Set(["_instructor", "solutions"]);
const MAX_LESSON_BYTES = 1_000_000;
const MAX_FILE_BYTES = 500_000;

export function cleanPath(raw: string): string[] | null {
  const parts = raw.replace(/\\/g, "/").split("/").filter((p) => p !== "" && p !== ".");
  if (parts.some((p) => p === "..")) return null;
  return parts;
}

/** Expand any .zip files in the upload into their contents. */
export function expandZips(files: IncomingFile[]): { files: IncomingFile[]; errors: string[] } {
  const out: IncomingFile[] = [];
  const errors: string[] = [];
  for (const f of files) {
    if (!f.path.toLowerCase().endsWith(".zip")) {
      out.push(f);
      continue;
    }
    const zipName = (cleanPath(f.path) ?? [f.path]).pop()!.replace(/\.zip$/i, "");
    try {
      const entries = unzipSync(f.data);
      for (const [p, data] of Object.entries(entries)) {
        if (p.endsWith("/")) continue; // folder entry
        const parts = cleanPath(p);
        if (!parts) continue;
        // A zip of a single lesson whose files sit at the top level: use the zip's name.
        const hasLessonDir = parts.some((s) => LESSON_RE.test(s));
        const path = !hasLessonDir && LESSON_RE.test(zipName) ? [zipName, ...parts] : parts;
        out.push({ path: path.join("/"), data });
      }
    } catch {
      errors.push(`${f.path}: not a readable .zip file.`);
    }
  }
  return { files: out, errors };
}

function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s\-/(])([a-z])/g, (_m, pre: string, c: string) => pre + c.toUpperCase())
    .trim();
}

/** Mission title, topic, difficulty and a short teaser from the briefing at the top of main.py. */
export function readBriefing(mainPy: string, slug: string) {
  const lines = mainPy.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  let topic = "";
  let difficulty: TierKey | null = null;
  for (const line of lines.slice(0, 15)) {
    const m = line.match(/MISSION\s+\d+\s*::\s*(.+?)\s*$/i);
    if (m && !title) title = titleCase(m[1]);
    const t = line.match(/Topic:\s*(.+?)\s*$/i);
    if (t && !topic) topic = t[1];
    const d = line.match(/Difficulty:\s*([A-Za-z]+)/i);
    if (d && !difficulty) difficulty = parseTier(d[1]);
  }
  // Teaser: the first paragraph of comment text after the second "# ===" rule.
  let rules = 0;
  const para: string[] = [];
  for (const line of lines.slice(0, 60)) {
    if (/^#\s*={5,}/.test(line)) {
      rules++;
      if (rules > 2) break;
      continue;
    }
    if (rules < 2) continue;
    if (!line.startsWith("#")) break;
    const text = line.replace(/^#\s?/, "").trim();
    if (!text) {
      if (para.length) break;
      continue;
    }
    para.push(text);
  }
  const fallback = titleCase(slug.replace(/^\d+_/, "").replace(/_/g, " "));
  let teaser = para.join(" ");
  if (teaser.length > 320) teaser = teaser.slice(0, 317).replace(/\s+\S*$/, "") + "...";
  return { title: title || fallback, topic: topic || fallback, teaser, difficulty };
}

/**
 * The mission's description in Arabic: the paragraph that starts with **الموجز:** near the top of guide.ar.md.
 * null when the guide has none. The text may be cut off somewhere below that paragraph.
 */
export function readArabicBrief(guideAr: string): string | null {
  return guideAr.match(/^\*\*الموجز:\*\*[ \t]*(\S.*?)[ \t]*\r?\n/m)?.[1] ?? null;
}

/** Group uploaded files into lessons, dropping junk and refusing instructor material. */
export function parseUpload(input: IncomingFile[]): ParseResult {
  const errors: string[] = [];
  const ignored: string[] = [];
  const groups = new Map<string, Record<string, Uint8Array>>();

  for (const f of input) {
    const parts = cleanPath(f.path);
    if (!parts || parts.length === 0) {
      ignored.push(f.path);
      continue;
    }
    const lower = parts.map((p) => p.toLowerCase());
    if (lower.some((p) => FORBIDDEN_SEGMENTS.has(p)) || lower[lower.length - 1] === "secret.txt") {
      return {
        lessons: [],
        errors: [
          `Refused: "${f.path}" looks like instructor material (_instructor/, solutions/ or secret.txt). ` +
            "Upload folders from lessons/ only. Nothing was saved.",
        ],
        ignored: [],
      };
    }
    const name = parts[parts.length - 1];
    if (
      parts.some((p) => JUNK_DIRS.has(p)) ||
      JUNK_FILES.has(name) ||
      name.endsWith(".pyc") ||
      name.toLowerCase().endsWith(".zip")
    ) {
      ignored.push(f.path);
      continue;
    }
    const idx = parts.findIndex((p) => LESSON_RE.test(p));
    if (idx === -1 || idx === parts.length - 1) {
      ignored.push(f.path);
      continue;
    }
    const slug = parts[idx];
    const rel = parts.slice(idx + 1).join("/");
    if (rel === "conftest.py") {
      ignored.push(f.path); // the portal adds its own conftest.py to every download
      continue;
    }
    if (!groups.has(slug)) groups.set(slug, {});
    groups.get(slug)![rel] = f.data;
  }

  const lessons: ParsedLesson[] = [];
  for (const [slug, files] of [...groups.entries()].sort()) {
    const missing = REQUIRED.filter((r) => !files[r]);
    if (missing.length) {
      errors.push(`${slug}: missing ${missing.join(", ")}. A lesson folder needs ${REQUIRED.join(", ")}.`);
      continue;
    }
    const totalBytes = Object.values(files).reduce((n, d) => n + d.length, 0);
    const big = Object.entries(files).find(([, d]) => d.length > MAX_FILE_BYTES);
    if (big || totalBytes > MAX_LESSON_BYTES) {
      errors.push(`${slug}: too large (${Math.round(totalBytes / 1024)} KB). Lessons should be a few small files.`);
      continue;
    }
    const mainPy = new TextDecoder().decode(files["main.py"]);
    if (!/=\s*\.\.\./.test(mainPy)) {
      errors.push(
        `${slug}: main.py has no blanks (...), so it looks like a finished solution. ` +
          "Upload the student version from lessons/.",
      );
      continue;
    }
    const brief = readBriefing(mainPy, slug);
    lessons.push({
      slug,
      number: parseInt(slug.match(LESSON_RE)![1], 10),
      ...brief,
      files,
      totalBytes,
    });
  }
  if (groups.size === 0 && errors.length === 0) {
    errors.push(
      "No lesson folders found. Pick a folder named like 01_variables_and_data_types " +
        "(or the whole lessons/ folder), or a .zip of one.",
    );
  }
  return { lessons, errors, ignored };
}

export function toBase64Map(files: Record<string, Uint8Array>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).map(([p, d]) => [p, Buffer.from(d).toString("base64")]));
}

export function fromBase64Map(files: Record<string, string>): Record<string, Uint8Array> {
  return Object.fromEntries(Object.entries(files).map(([p, b]) => [p, new Uint8Array(Buffer.from(b, "base64"))]));
}
