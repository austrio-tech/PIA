// Builds the zip a student downloads: their own copy of the lesson (lib/variants/build.ts) plus a
// conftest.py stamped with their agent ID (lib/debrief.ts).

import { zipSync, strToU8 } from "fflate";
import { conftestFor, seal } from "./debrief.ts";
import { buildStudentLesson } from "./variants/build.ts";

/** Everything in a student's folder: their already-built files plus the stamped conftest.py. */
export function lessonFolder(opts: {
  slug: string;
  number: number;
  files: Record<string, Uint8Array>;
  agentId: string;
  codename: string;
  needed: string[];
}): Record<string, Uint8Array> {
  const seals: Record<string, string> = {};
  for (const name of ["test_main.py", "mission_control.py"]) {
    if (opts.files[name]) seals[name] = seal(opts.files[name]);
  }
  const conftest = strToU8(
    conftestFor({
      agentId: opts.agentId,
      codename: opts.codename,
      slug: opts.slug,
      number: opts.number,
      seals,
      needed: opts.needed,
    }),
  );
  return { ...opts.files, "conftest.py": conftest };
}

/** Zip already-built student files. */
export function zipLesson(opts: Parameters<typeof lessonFolder>[0]): Uint8Array {
  const entries = Object.entries(lessonFolder(opts)).map(([path, data]) => [`${opts.slug}/${path}`, data]);
  return zipSync(Object.fromEntries(entries), { level: 6 });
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
