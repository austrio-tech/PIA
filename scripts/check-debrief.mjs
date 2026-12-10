// Developer check: the debrief code printed by the Python conftest.py must be
// the one the server expects. Uses the real lessons and solutions, and real pytest.
//
//   node scripts/check-debrief.mjs [path/to/lessons] [path/to/_instructor/solutions] [tmpdir]
//
// For every lesson that has a solution it checks: the solution earns the
// correct code; the stub prints "locked"; an edited test_main.py is refused.

import { readdirSync, readFileSync, statSync, mkdtempSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { join, relative, dirname, resolve } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import { unzipSync } from "fflate";
import { parseUpload } from "../lib/lessons.ts";
import { buildLessonZip } from "../lib/package.ts";
import { debriefCode } from "../lib/debrief.ts";

const lessonsDir = resolve(process.argv[2] ?? "../lessons");
const solutionsDir = resolve(process.argv[3] ?? "../_instructor/solutions");
const scratch = mkdtempSync(join(process.argv[4] ?? tmpdir(), "pia-debrief-"));

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

// Same shape as a browser folder upload: paths start with the picked folder's name.
const base = dirname(lessonsDir);
const upload = walk(lessonsDir).map((full) => ({
  path: relative(base, full).replace(/\\/g, "/"),
  data: new Uint8Array(readFileSync(full)),
}));
const parsed = parseUpload(upload);
console.log(`Parsed ${parsed.lessons.length} lessons; ${parsed.errors.length} errors; ignored: ${parsed.ignored.join(", ") || "-"}`);
for (const e of parsed.errors) console.log("  ERROR", e);
for (const l of parsed.lessons) console.log(`  ${l.slug}  "${l.title}"  [${l.topic}]  ${Object.keys(l.files).join(", ")}`);

function runPytest(dir) {
  const r = spawnSync("python", ["-m", "pytest", "-q", "-p", "no:cacheprovider"], {
    cwd: dir,
    encoding: "utf8",
    env: { ...process.env, VAULT_FAST: "1", NO_COLOR: "1", PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" },
  });
  return (r.stdout || "") + (r.stderr || "");
}

let failures = 0;
const check = (ok, label) => {
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok) failures++;
};

const agentId = "PIA-TST42";
for (const lesson of parsed.lessons) {
  const solution = join(solutionsDir, lesson.slug, "main.py");
  if (!existsSync(solution)) continue;
  console.log(`\n${lesson.slug}`);
  const zip = unzipSync(buildLessonZip({ ...lesson, agentId, codename: "Test Agent" }));
  const dir = join(scratch, lesson.slug);
  for (const [p, data] of Object.entries(zip)) {
    const out = join(scratch, p);
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, data);
  }
  const expected = debriefCode(agentId, lesson.slug);

  const stubOut = runPytest(dir);
  check(/DEBRIEF CODE: locked/.test(stubOut) && !stubOut.includes(expected), "stub main.py: code locked");

  writeFileSync(join(dir, "main.py"), readFileSync(solution));
  const solvedOut = runPytest(dir);
  const printed = solvedOut.match(/^\s{8}([A-Z2-7]{4}-[A-Z2-7]{4})\s*$/m)?.[1];
  check(printed === expected, `solution: pytest printed ${printed ?? "no code"}, server expects ${expected}`);
  if (printed !== expected) console.log(solvedOut.split("\n").slice(-25).join("\n"));

  writeFileSync(join(dir, "test_main.py"), readFileSync(join(dir, "test_main.py"), "utf8") + "\n# edited\n");
  const editedOut = runPytest(dir);
  check(/changed since you downloaded/.test(editedOut) && !editedOut.includes(expected), "edited test_main.py: code refused");
}

rmSync(scratch, { recursive: true, force: true });
console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll debrief checks passed.");
process.exit(failures ? 1 : 0);
