// Builds the zip a student downloads: the lesson folder plus a conftest.py
// stamped with their agent ID (see lib/debrief.ts).

import { zipSync, strToU8 } from "fflate";
import { conftestFor, seal } from "./debrief.ts";

export function buildLessonZip(opts: {
  slug: string;
  number: number;
  files: Record<string, Uint8Array>;
  agentId: string;
  codename: string;
}): Uint8Array {
  const seals: Record<string, string> = {};
  for (const name of ["test_main.py", "mission_control.py"]) {
    if (opts.files[name]) seals[name] = seal(opts.files[name]);
  }
  const entries: Record<string, Uint8Array> = {};
  for (const [path, data] of Object.entries(opts.files)) entries[`${opts.slug}/${path}`] = data;
  entries[`${opts.slug}/conftest.py`] = strToU8(
    conftestFor({ agentId: opts.agentId, codename: opts.codename, slug: opts.slug, number: opts.number, seals }),
  );
  return zipSync(entries, { level: 6 });
}
