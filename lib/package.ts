// Builds the zip a student downloads: their own copy of the lesson (lib/variants/build.ts) plus a
// conftest.py stamped with their agent ID (lib/debrief.ts).

import { zipSync, strToU8 } from "fflate";
import { conftestFor, seal } from "./debrief.ts";
import { buildStudentLesson } from "./variants/build.ts";

/** Zip already-built student files. */
export function zipLesson(opts: {
  slug: string;
  number: number;
  files: Record<string, Uint8Array>;
  agentId: string;
  codename: string;
  needed: string[];
}): Uint8Array {
  const seals: Record<string, string> = {};
  for (const name of ["test_main.py", "mission_control.py"]) {
    if (opts.files[name]) seals[name] = seal(opts.files[name]);
  }
  const entries: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(opts.files)) entries[`${opts.slug}/${path}`] = data;
  entries[`${opts.slug}/conftest.py`] = strToU8(
    conftestFor({
      agentId: opts.agentId,
      codename: opts.codename,
      slug: opts.slug,
      number: opts.number,
      seals,
      needed: opts.needed,
    }),
  );
  return zipSync(entries, { level: 6 });
}

/** One student's download: run the generator, fill the templates, zip with the stamped conftest.py. */
export async function buildLessonZip(opts: {
  slug: string;
  number: number;
  files: Record<string, Uint8Array>; // the uploaded templates
  generator: { version: number; code: string };
  agentId: string;
  codename: string;
}): Promise<Uint8Array> {
  const built = await buildStudentLesson(opts);
  return zipLesson({ ...opts, files: built.files, needed: Object.keys(built.answers) });
}
