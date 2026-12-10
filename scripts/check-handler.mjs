// Developer check for the Handler (chatbot), on the real lessons. No AI calls.
//
//   node scripts/check-handler.mjs [path/to/lessons]
//
// Checks that: every lesson splits into parts and every blank belongs to one;
// questions find the right mission and part; the context sent to the AI never
// contains a stored right answer or the answer decoder; and the reply guard
// blanks out finished lines (but leaves placeholders and the student's own code).

import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseMission, detectParts, detectMission, testsFor, cleanTests } from "../lib/handler/mission.ts";
import { buildSystemPrompt } from "../lib/handler/prompt.ts";
import { redactBlanks } from "../lib/handler/guard.ts";

const lessonsDir = resolve(process.argv[2] ?? "../lessons");
let failures = 0;
let passes = 0;
function check(ok, what) {
  if (ok) passes++;
  else {
    failures++;
    console.log(`  FAIL  ${what}`);
  }
}

const lessons = readdirSync(lessonsDir)
  .filter((d) => /^\d{2,3}_/.test(d) && existsSync(join(lessonsDir, d, "main.py")))
  .sort()
  .map((slug) => {
    const main = readFileSync(join(lessonsDir, slug, "main.py"), "utf8");
    const tests = readFileSync(join(lessonsDir, slug, "test_main.py"), "utf8");
    const title = (main.match(/MISSION\s+\d+\s*::\s*(.+?)\s*$/m)?.[1] ?? slug).trim();
    return { slug, number: Number(slug.slice(0, slug.indexOf("_"))), title, topic: slug, main, tests, doc: parseMission(main) };
  });

// 1. Parts and blanks
for (const l of lessons) {
  const { doc } = l;
  console.log(`${l.slug}: ${doc.parts.length} parts / ${doc.blanks.length} blanks`);
  console.log(`  ${doc.parts.map((p) => `${p.key}${p.aliases.length > 1 ? `(${p.aliases.join(",")})` : ""}`).join("  ")}`);
  check(doc.parts.length >= 3, `${l.slug}: found at least 3 parts`);
  const inParts = new Set(doc.parts.flatMap((p) => p.blanks));
  for (const b of doc.blanks) check(inParts.has(b), `${l.slug}: blank ${b} belongs to a part`);
  check(!/mission_control\.run/.test(doc.body), `${l.slug}: the mission-control tail is cut off`);
  check(doc.briefing.includes("MISSION"), `${l.slug}: the briefing is kept`);
}

// 2. No stored answers, no decoder, in anything the AI sees
for (const l of lessons) {
  const secrets = new Set();
  for (const block of l.tests.matchAll(/^_[A-Z0-9_]*DATA\s*=\s*\{([\s\S]*?)^\}/gm)) {
    for (const m of block[1].matchAll(/:\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)) {
      if (m[1].length > 3) secrets.add(m[1]); // one-character values like "7" turn up in ordinary hints
    }
  }
  check(secrets.size > 0, `${l.slug}: found the stored answers to look for`);
  const contexts = [null, ...l.doc.parts].map((p) => {
    const focus = p ? [p] : [];
    return buildSystemPrompt({ mission: l, missionsSoFar: [l], doc: l.doc, focus, tests: testsFor(l.tests, focus) });
  });
  const all = contexts.join("\n") + cleanTests(l.tests);
  let leaked = [...secrets].filter((s) => all.includes(s));
  check(leaked.length === 0, `${l.slug}: no stored answer reaches the AI (${leaked.slice(0, 5).join(", ")})`);
  check(!/_unpack|_DATA|_TABLE|maketrans|mission_control import/.test(all), `${l.slug}: no decoder or answer table reaches the AI`);
  const withTests = l.doc.parts.filter((p) => testsFor(l.tests, [p]).length > 0).length;
  check(withTests === l.doc.parts.length, `${l.slug}: every part has test hints (${withTests}/${l.doc.parts.length})`);
}

// 3. Finding the mission and the part
const byNum = (n) => lessons.find((l) => l.number === n);
// [question, the mission it names (null: none, so the picked one is used), the picked mission, the part]
const cases = [
  ["Can you help with lock 3 of the operation python vault?", 1, 2, "lock3"],
  ["I'm stuck on the third lock", null, 1, "lock3"],
  ["test_lock4_crack_the_keypad keeps failing", null, 1, "lock4"],
  ["what type should vault_floor be?", null, 1, "lock2"],
  ["mission 2 station 6, what is bool of an empty string?", 2, 5, "station6"],
  ["Operation Lift-Off: how do I get the imaginary part?", 2, 1, null],
  ["layer 4 in the cipher room makes no sense", 3, 1, "step6"],
  ["how do I peel layers 2", null, 3, "step5"],
  ["The Invisible Agent lock 5 UV scanner", 4, 1, "lock5"],
  ["evidence 7 please", null, 5, "evidence7"],
  ["module 4: fix the timer display, I don't get //", null, 6, "module4"],
  ["laser maze zone 3, chained comparisons?", 7, 1, "zone3"],
  ["what goes in the entrance of the laser maze?", 7, 7, "entrance"],
  ["I don't get sensor 9", null, 7, "zone4"],
];
for (const [q, named, picked, part] of cases) {
  const m = detectMission(q, lessons);
  check((m?.number ?? null) === named, `"${q}" names mission ${named} (got ${m?.number ?? "none"})`);
  const l = m ?? byNum(picked);
  const found = detectParts(q, l.doc)[0]?.key ?? null;
  if (part) check(found === part, `"${q}" -> ${part} (got ${found})`);
}
check(detectMission("how do I write a for loop?", lessons) === null, "a general question names no mission");

// 4. The reply guard
const vault = byNum(1);
const g1 = redactBlanks("Try this:\n```python\nvault_code = int(intercepted_code) + 1\n```", vault.doc.blanks);
check(g1.redacted.includes("vault_code") && !g1.text.includes("int(intercepted_code) + 1"), "guard: blanks a finished line in code");
const g2 = redactBlanks("So `type_of_mystery_1 = str` would do it.", vault.doc.blanks);
check(g2.redacted.length === 1 && !g2.text.includes("= str"), "guard: blanks a finished line inline");
const g3 = redactBlanks("Your line `vault_code = ...` is where the answer goes. Is vault_code == 1338? Try it.", vault.doc.blanks);
check(g3.redacted.length === 0, "guard: leaves placeholders and comparisons alone");
const g4 = redactBlanks('You wrote `vault_code = "1337" + "1"`. What does + do to text?', vault.doc.blanks, 'my code: vault_code = "1337" + "1"');
check(g4.redacted.length === 0, "guard: leaves the student's own line alone");
const g5 = redactBlanks("In another situation: `score = 10`, then `bonus = score + 5`.", vault.doc.blanks);
check(g5.redacted.length === 0, "guard: leaves examples with other names alone");
const g6 = redactBlanks("guards = 4\nalarm_on=False", vault.doc.blanks);
check(g6.redacted.length === 2, "guard: catches several blanks without spaces");

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
