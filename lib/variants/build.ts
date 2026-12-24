// One student's copy of a lesson: run the lesson's generator with the student's seed, then fill the
// placeholders in the lesson files.
//
// Placeholders (in .py files):
//   {{$name}}      the value of data[name] as text (for comments and prose)
//   {{$name!r}}    the value of data[name] as a Python literal (for code)
//   {{$_SALT}}     this student's salt (agent|slug)
//   {{$_DATA}}     a dict literal: answer name -> its check string
//   {{$SEALED}}    the sealed picture: SEALED = [(lock, cipher_hex, check), ...]
//
// The check string of an answer is sha256(f"{salt}|{name}|{value!r}")[:16]: one-way, so a student can
// test a value against it but can't read the answer out of it. Python's side lives in each lesson's
// mission_control.py (_same / _near) and must compute exactly this.

import { createHash } from "node:crypto";
import { pyLiteral, pyRepr, pyText, type PyValue } from "./py.ts";
import { makeVariant, seedWords, type GeneratorInfo, type Variant } from "./sandbox.ts";

export const PLACEHOLDER = /\{\{\$([A-Za-z_][A-Za-z0-9_]*)(!r)?\}\}/g;
const SPECIAL = new Set(["_SALT", "_DATA", "SEALED"]);
const RENDERED = /\.(py|txt)$/i;
export const NOT_SHIPPED = new Set(["guide.md", "guide.ar.md"]);

const sha256hex = (s: string | Buffer) => createHash("sha256").update(s).digest("hex");

export const saltFor = (agentId: string, slug: string) => `${agentId}|${slug}`;

/** The check string for one answer (Python: mission_control._same). */
export function answerCheck(salt: string, name: string, value: PyValue): string {
  return sha256hex(Buffer.from(`${salt}|${name}|${pyRepr(value)}`, "utf8")).slice(0, 16);
}

/** Every {{$...}} name used in a text. */
export function placeholdersIn(text: string): { name: string; literal: boolean }[] {
  return [...text.matchAll(PLACEHOLDER)].map((m) => ({ name: m[1], literal: !!m[2] }));
}

// ---------------------------------------------------------------- the sealed picture (port of lesson 01's mission_control)

function keystream(key: string, length: number): Buffer {
  const parts: Buffer[] = [];
  let total = 0;
  for (let counter = 0; total < length; counter++) {
    const block = createHash("sha256").update(`${key}#${counter}`, "utf8").digest();
    parts.push(block);
    total += block.length;
  }
  return Buffer.concat(parts).subarray(0, length);
}

function xor(data: Buffer, key: string): Buffer {
  const ks = keystream(key, data.length);
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i++) out[i] = data[i] ^ ks[i];
  return out;
}

/** SEALED = [...] for a picture: line i is sealed with lock (i % locks) and only opens with that lock's right values. */
export function sealedBlock(picture: string[], mission: string, locks: PyValue[]): string {
  if (!locks.length) throw new Error("the generator returned no locks for the picture");
  const rows = picture.map((line, lineNo) => {
    const lock = lineNo % locks.length;
    const key = `${mission}|lock${lock}|${pyRepr(locks[lock])}`;
    const data = Buffer.from(line, "ascii");
    const cipher = xor(data, `${key}|line${lineNo}`).toString("hex");
    return `    (${lock}, "${cipher}", "${sha256hex(data).slice(0, 16)}"),`;
  });
  return ["SEALED = [", ...rows, "]"].join("\n");
}

// ---------------------------------------------------------------- rendering

export type RenderContext = {
  data: Record<string, PyValue>;
  salt: string;
  checks: Record<string, string>;
  sealed: string | null;
};

function dictLiteral(checks: Record<string, string>): string {
  const lines = Object.entries(checks).map(([k, v]) => `    "${k}": "${v}",`);
  return lines.length ? ["{", ...lines, "}"].join("\n") : "{}";
}

/** Fill every placeholder; throws on an unknown name, so a broken lesson never reaches a student. */
export function renderText(text: string, ctx: RenderContext, fileName: string): string {
  return text.replace(PLACEHOLDER, (_all, name: string, lit: string | undefined) => {
    if (SPECIAL.has(name)) {
      if (lit) throw new Error(`${fileName}: {{$${name}}} can't take !r`);
      if (name === "_SALT") return ctx.salt;
      if (name === "_DATA") return dictLiteral(ctx.checks);
      if (ctx.sealed === null) throw new Error(`${fileName}: uses {{$SEALED}} but the generator has no picture`);
      return ctx.sealed;
    }
    const value = ctx.data[name];
    if (value === undefined) throw new Error(`${fileName}: {{$${name}}} isn't in the generator's data`);
    return lit ? pyLiteral(value) : pyText(value);
  });
}

export type StudentLesson = {
  files: Record<string, Uint8Array>; // what goes in the zip (the guides left out)
  answers: Record<string, PyValue>;
  version: number;
};

/** Build one student's files from the lesson templates and the generator. */
export async function buildStudentLesson(opts: {
  slug: string;
  files: Record<string, Uint8Array>;
  generator: { version: number; code: string };
  agentId: string;
}): Promise<StudentLesson & { info: GeneratorInfo; variant: Variant }> {
  const { info, variant } = await makeVariant(
    opts.generator.code,
    seedWords(opts.slug, opts.generator.version, opts.agentId),
  );
  const salt = saltFor(opts.agentId, opts.slug);
  const checks = Object.fromEntries(
    Object.entries(variant.answers).map(([name, value]) => [name, answerCheck(salt, name, value)]),
  );
  const sealed =
    info.picture && variant.locks ? sealedBlock(info.picture, info.mission ?? opts.slug, variant.locks) : null;
  const ctx: RenderContext = { data: variant.data, salt, checks, sealed };

  const out: Record<string, Uint8Array> = {};
  const dec = new TextDecoder();
  for (const [path, bytes] of Object.entries(opts.files)) {
    if (NOT_SHIPPED.has(path)) continue;
    out[path] = RENDERED.test(path) ? new TextEncoder().encode(renderText(dec.decode(bytes), ctx, path)) : bytes;
  }
  return { files: out, answers: variant.answers, version: info.version, info, variant };
}

/** The answer part of a debrief code: name=repr pairs, sorted by name (Python: sorted()). */
export function answerProof(answers: Record<string, PyValue>): string {
  return Object.keys(answers)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((n) => `${n}=${pyRepr(answers[n])}`)
    .join("|");
}
