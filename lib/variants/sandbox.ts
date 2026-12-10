// Runs a lesson generator inside a QuickJS sandbox (WebAssembly). The generator is instructor-uploaded
// code, so it gets no Node, no network, no files and no environment: just the prelude (prelude.ts), a
// seeded random generator, a memory cap and a time limit. A fresh sandbox per run, so nothing carries
// over between students.

import { createHash } from "node:crypto";
import {
  newQuickJSWASMModuleFromVariant,
  shouldInterruptAfterDeadline,
  type QuickJSWASMModule,
} from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import { PRELUDE } from "./prelude.ts";
import type { PyValue } from "./py.ts";

export type GeneratorInfo = { version: number; mission: string | null; picture: string[] | null };
export type Variant = {
  data: Record<string, PyValue>;
  answers: Record<string, PyValue>;
  locks: PyValue[] | null;
};

const TIME_LIMIT_MS = 2000;
const MEMORY_LIMIT = 64 * 1024 * 1024;

const g = globalThis as unknown as { __piaQuickJS?: Promise<QuickJSWASMModule> };
function quickjs(): Promise<QuickJSWASMModule> {
  if (!g.__piaQuickJS) {
    g.__piaQuickJS = newQuickJSWASMModuleFromVariant(variant);
    g.__piaQuickJS.catch(() => (g.__piaQuickJS = undefined));
  }
  return g.__piaQuickJS;
}

export class GeneratorError extends Error {}

/** Generators are written as `export default { ... }`; the sandbox runs scripts, so make that a global. */
export function prepareGenerator(code: string): string {
  const src = code.replace(/^﻿/, "");
  const matches = src.match(/^\s*export\s+default\s+/gm) ?? [];
  if (matches.length !== 1) throw new GeneratorError("The file must contain exactly one `export default { ... }`.");
  if (/^\s*(import\s|export\s+(?!default))/m.test(src))
    throw new GeneratorError("A generator can't import or export anything else: it runs on its own.");
  return src.replace(/^(\s*)export\s+default\s+/m, "$1globalThis.__gen = ");
}

/** The 4 seed words for one student and one lesson version. */
export function seedWords(slug: string, version: number, agentId: string): number[] {
  const d = createHash("sha256").update(`PIA-VARIANT|${slug}|v${version}|${agentId}`, "utf8").digest();
  return [0, 4, 8, 12].map((i) => d.readUInt32BE(i));
}

type RunOut = { info: GeneratorInfo; variant: Variant | null };

async function run(code: string, seed: number[] | null): Promise<RunOut> {
  const QuickJS = await quickjs();
  const runtime = QuickJS.newRuntime();
  runtime.setMemoryLimit(MEMORY_LIMIT);
  runtime.setMaxStackSize(1024 * 1024);
  runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + TIME_LIMIT_MS));
  const vm = runtime.newContext();
  try {
    const call = seed
      ? `__normResult(__gen.make(__makeRng(${seed.join(",")}), __py))`
      : "null";
    // Values must depend on the seed only, so a re-download gives the same values: no Math.random(), no clock.
    const script = `${PRELUDE}
Math.random = function () { throw new Error("use rng.random() (seeded), not Math.random()"); };
globalThis.Date = undefined;
${prepareGenerator(code)}
;(function () {
  var gen = globalThis.__gen;
  if (!gen || typeof gen !== "object") throw new Error("export default must be an object");
  if (!Number.isInteger(gen.version) || gen.version < 1) throw new Error("version must be a whole number, 1 or more");
  if (typeof gen.make !== "function") throw new Error("the generator needs a make(rng, py) function");
  var picture = gen.picture === undefined || gen.picture === null ? null : gen.picture;
  if (picture !== null && (!Array.isArray(picture) || picture.some(function (l) { return typeof l !== "string" || /[^\x20-\x7e]/.test(l); })))
    throw new Error("picture must be a list of plain ASCII lines");
  return JSON.stringify({
    info: { version: gen.version, mission: typeof gen.mission === "string" ? gen.mission : null, picture: picture },
    variant: ${call},
  });
})()`;
    const result = vm.evalCode(script, "generator.js");
    if (result.error) {
      const err = vm.dump(result.error) as { name?: string; message?: string } | string;
      result.error.dispose();
      const msg = typeof err === "string" ? err : `${err?.name ?? "Error"}: ${err?.message ?? "unknown"}`;
      throw new GeneratorError(msg.includes("interrupted") ? `took longer than ${TIME_LIMIT_MS / 1000} s` : msg);
    }
    const json = vm.getString(result.value);
    result.value.dispose();
    return JSON.parse(json) as RunOut;
  } finally {
    vm.dispose();
    runtime.dispose();
  }
}

/** Read a generator's version, mission id and picture (no values made). */
export async function generatorInfo(code: string): Promise<GeneratorInfo> {
  return (await run(code, null)).info;
}

/** Make one student's values. */
export async function makeVariant(code: string, seed: number[]): Promise<{ info: GeneratorInfo; variant: Variant }> {
  const out = await run(code, seed);
  return { info: out.info, variant: out.variant! };
}
