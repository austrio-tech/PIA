// The quality bar for lessons with per-student values. For many made-up students it builds the exact zip
// the portal would send (lib/package.ts), then runs REAL pytest and python:
//   - the blank main.py: test_00 passes, the rest fail kindly, no crash, `python main.py` works, code locked
//   - the solution (rendered with the same student's values): every test passes, and pytest prints the
//     debrief code the server expects; `python main.py` shows the finale
//   - a friend's solved main.py (another student's values): must NOT pass
//   - an edited test_main.py: the code is refused
//   - no placeholder left, ASCII only, and no answer readable in test_main.py / mission_control.py / conftest.py
//
//   node scripts/check-lessons.mjs [NN ...] [--seeds 12] [--jobs 6] [--keep]
//   (paths: ../lessons, ../_instructor/solutions, ../_instructor/generators)

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { parseUpload } from "../lib/lessons.ts";
import { zipLesson } from "../lib/package.ts";
import { answerProof, buildStudentLesson, renderText, saltFor } from "../lib/variants/build.ts";
import { pyLiteral, pyRepr, pyText } from "../lib/variants/py.ts";
import { generatorInfo } from "../lib/variants/sandbox.ts";
import { debriefCode } from "../lib/debrief.ts";

const args = process.argv.slice(2);
const flag = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : dflt; };
const SEEDS = Number(flag("--seeds", 12));
const PARALLEL = Number(flag("--jobs", 6)); // students checked at the same time (lower it on a busy machine)
const keep = args.includes("--keep") && args.splice(args.indexOf("--keep"), 1);
const only = args.filter((a) => /^\d{2,3}(_|$)/.test(a)).map((a) => a.match(/^\d+/)[0]);
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const lessonsDir = join(ROOT, "lessons");
const solutionsDir = join(ROOT, "_instructor", "solutions");
const generatorsDir = join(ROOT, "_instructor", "generators");
const scratch = mkdtempSync(join(tmpdir(), "pia-lessons-"));


function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}
// Only the asked-for lessons are read, so one lesson can be checked while others are still being written.
const wanted = (dir) => !only.length || only.includes(dir.match(/^\d+/)?.[0]);
const upload = readdirSync(lessonsDir).filter(wanted).map((d) => join(lessonsDir, d)).filter((d) => statSync(d).isDirectory())
  .flatMap(walk).map((full) => ({
  path: relative(dirname(lessonsDir), full).replace(/\\/g, "/"),
  data: new Uint8Array(readFileSync(full)),
}));
const parsed = parseUpload(upload);
for (const e of parsed.errors) console.log("UPLOAD ERROR", e);

function run(cmd, argv, cwd) {
  return new Promise((done) => {
    const child = spawn(cmd, argv, {
      cwd,
      env: { ...process.env, VAULT_FAST: "1", NO_COLOR: "1", PYTHONDONTWRITEBYTECODE: "1", PYTHONIOENCODING: "utf-8" },
    });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => done({ code, out }));
  });
}
const pytest = (dir) => run("python", ["-m", "pytest", "-q", "-p", "no:cacheprovider", "-rN"], dir);
const playMain = (dir) => run("python", ["main.py"], dir);
const counts = (out) => {
  const m = (word) => Number(out.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
  return { passed: m("passed"), failed: m("failed"), skipped: m("skipped"), errors: m("error") };
};
const crashed = (out) => /Traceback \(most recent call last\)|INTERNALERROR|^E\s{3}/m.test(out);

async function pool(items, worker) {
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < items.length) { const i = next++; results[i] = await worker(items[i], i); }
  }));
  return results;
}

let totalFailures = 0;
for (const lesson of parsed.lessons) {
  const nn = lesson.slug.match(/^\d+/)[0];
  if (only.length && !only.includes(nn)) continue;
  const genPath = join(generatorsDir, `${lesson.slug}.js`);
  const solPath = join(solutionsDir, lesson.slug, "main.py");
  if (!existsSync(genPath)) { console.log(`\n${lesson.slug}: no generator yet (${relative(ROOT, genPath)}), skipped`); continue; }
  console.log(`\n${lesson.slug}  (${SEEDS} students)`);
  const code = readFileSync(genPath, "utf8");
  const solution = existsSync(solPath) ? readFileSync(solPath, "utf8") : null;
  const failures = [];
  const fail = (seed, what) => failures.push(`student ${seed}: ${what}`);

  // Build every student's copy first (also gives us every friend's solution).
  const students = [];
  let version;
  try {
    version = (await generatorInfo(code)).version;
  } catch (e) {
    console.log(`  FAIL  the generator doesn't load: ${e.message}`);
    totalFailures++;
    continue;
  }
  for (let i = 1; i <= SEEDS; i++) {
    const agentId = `PIA-T${String(i).padStart(4, "0")}`;
    let built;
    try {
      built = await buildStudentLesson({ slug: lesson.slug, files: lesson.files, generator: { version, code }, agentId });
    } catch (e) {
      fail(i, `building the copy failed: ${e.message}`);
      continue;
    }
    const ctx = {
      data: { ...built.variant.answers, ...built.variant.data },
      salt: saltFor(agentId, lesson.slug),
      checks: {},
      sealed: null,
    };
    let solved = null;
    if (solution) {
      try { solved = renderText(solution, ctx, "solution main.py"); } catch (e) { fail(i, e.message); }
    }
    students.push({ i, agentId, built, solved });
  }
  if (!solution) failures.push(`no solution template at ${relative(ROOT, solPath)}`);

  await pool(students, async (s) => {
    const { i, agentId, built } = s;
    const dir = join(scratch, `${nn}-${i}`);
    const zip = unzipSync(zipLesson({
      slug: lesson.slug, number: lesson.number, files: built.files, agentId, codename: "Test Agent",
      needed: Object.keys(built.answers),
    }));
    for (const [p, data] of Object.entries(zip)) {
      const out = join(dir, p);
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, data);
    }
    const folder = join(dir, lesson.slug);
    const texts = Object.fromEntries(Object.entries(zip).map(([p, d]) => [p.split("/").pop(), Buffer.from(d).toString("latin1")]));

    // static checks
    for (const [name, text] of Object.entries(texts)) {
      if (text.includes("{{$")) fail(i, `${name}: a placeholder was left in`);
      if (/[^\x09\x0a\x0d\x20-\x7e]/.test(text)) fail(i, `${name}: has non-ASCII characters`);
    }
    for (const [name, value] of Object.entries(built.answers)) {
      const forms = [...new Set([pyRepr(value), pyLiteral(value), pyText(value)])]
        .filter((f) => f.length >= 3 && !["True", "False", "None"].includes(f));
      for (const f of forms) {
        const re = new RegExp(`(^|[^A-Za-z0-9_.])${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_])`);
        if (re.test(texts["main.py"] ?? "")) continue; // shown to the student anyway (data from the task)
        for (const file of ["test_main.py", "mission_control.py", "conftest.py"])
          if (re.test(texts[file] ?? "")) fail(i, `answer ${name} = ${f} can be read in ${file}`);
      }
    }

    // the blank copy
    const stub = await pytest(folder);
    const c = counts(stub.out);
    if (crashed(stub.out)) fail(i, `stub: a test crashed:\n${stub.out.slice(-1500)}`);
    if (c.passed !== 1) fail(i, `stub: ${c.passed} passed (expected only test_00)`);
    if (!/DEBRIEF CODE: locked/.test(stub.out)) fail(i, "stub: the debrief code wasn't locked");
    const stubPlay = await playMain(folder);
    if (stubPlay.code !== 0 || crashed(stubPlay.out)) fail(i, `stub: python main.py crashed:\n${stubPlay.out.slice(-800)}`);

    if (!s.solved) return;
    // a friend's finished main.py must not work here
    const friend = students[(students.indexOf(s) + 1) % students.length];
    if (friend && friend !== s && friend.solved) {
      writeFileSync(join(folder, "main.py"), friend.solved);
      const fr = await pytest(folder);
      const fc = counts(fr.out);
      if (fc.failed === 0) fail(i, "a friend's solved main.py passes every test here");
      if (crashed(fr.out)) fail(i, `friend's copy: a test crashed:\n${fr.out.slice(-1200)}`);
    }

    // the solution
    writeFileSync(join(folder, "main.py"), s.solved);
    const sol = await pytest(folder);
    const sc = counts(sol.out);
    const expected = debriefCode(agentId, lesson.slug, answerProof(built.answers));
    const printed = sol.out.match(/^\s{8}([A-Z2-7]{4}-[A-Z2-7]{4})\s*$/m)?.[1];
    if (sc.failed || sc.errors || sc.skipped) fail(i, `solution: ${sc.failed} failed, ${sc.skipped} skipped:\n${sol.out.slice(-2500)}`);
    if (printed !== expected) fail(i, `solution: pytest printed ${printed ?? "no code"}, the server expects ${expected}`);
    const play = await playMain(folder);
    if (play.code !== 0 || crashed(play.out)) fail(i, `solution: python main.py crashed:\n${play.out.slice(-800)}`);
    if (!/COMPLETE/.test(play.out)) fail(i, `solution: python main.py didn't reach the finale:\n${play.out.slice(-1200)}`);
    if (i === 1) s.finale = play.out;

    // an edited test file is refused
    writeFileSync(join(folder, "test_main.py"), texts["test_main.py"] + "\n# edited\n");
    const edited = await pytest(folder);
    if (!/changed since you downloaded/.test(edited.out) || edited.out.includes(expected)) fail(i, "an edited test_main.py was not refused");
  });

  const first = students[0];
  if (first?.finale) console.log(first.finale.split("\n").filter((l) => l.trim()).slice(-24).map((l) => "    | " + l).join("\n"));
  const ver = first?.built.version;
  console.log(`  generator version ${ver}; ${Object.keys(first?.built.answers ?? {}).length} answers; files: ${Object.keys(first?.built.files ?? {}).join(", ")}`);
  if (failures.length) {
    console.log(`  FAIL  ${failures.length} problem(s):`);
    for (const f of failures.slice(0, 12)) console.log("   - " + f.replace(/\n/g, "\n     "));
  } else console.log(`  PASS  every check, for all ${SEEDS} students`);
  totalFailures += failures.length;
}

if (!keep) rmSync(scratch, { recursive: true, force: true });
else console.log(`\nKept the student folders in ${scratch}`);
console.log(totalFailures ? `\n${totalFailures} problem(s).` : "\nAll lesson checks passed.");
process.exit(totalFailures ? 1 : 0);
