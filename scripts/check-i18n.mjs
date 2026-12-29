// Checks the two languages (lib/i18n): the same keys and shapes, no Arabic text left empty or in English, the same
// `code` words and **bold** marks, every rank and badge named, and no English text typed straight into a student page.
//
//   node scripts/check-i18n.mjs

import { readFileSync } from "node:fs";
import { en } from "../lib/i18n/en.ts";
import { ar } from "../lib/i18n/ar.ts";
import { RANKS } from "../lib/progress.ts";
import { BADGES } from "../lib/badges.ts";
import { fmtDate } from "../lib/i18n/index.ts";

let passes = 0;
let failures = 0;
const check = (ok, what) => {
  if (ok) return passes++;
  failures++;
  console.log(`  FAIL  ${what}`);
};

const ARABIC = /[\u0600-\u06FF]/;
const EMPTY_OK = new Set(["guide.englishOnly"]); // only ever shown on an Arabic page
const codes = (s) => [...s.matchAll(/`[^`]+`/g)].map((m) => m[0]).sort();

function compare(a, b, path) {
  check(typeof a === typeof b, `${path}: same kind in both languages`);
  if (typeof a === "object" && a && b) {
    check(Object.keys(a).sort().join() === Object.keys(b).sort().join(), `${path}: same keys`);
    for (const k of Object.keys(a)) if (k in b) compare(a[k], b[k], path ? `${path}.${k}` : k);
  } else if (typeof a === "string") {
    check(EMPTY_OK.has(path) || a.trim(), `${path}: English isn't empty`);
    check(ARABIC.test(b), `${path}: is in Arabic`);
    check(!ARABIC.test(a), `${path}: the English has no Arabic in it`);
    for (const c of codes(a)) check(codes(b).includes(c), `${path}: the Arabic keeps ${c}`);
    for (const s of [a, b]) check((s.match(/\*\*/g) ?? []).length % 2 === 0, `${path}: ** in pairs`);
  } else if (typeof a === "function") {
    // Markers in, markers out: every value an English text shows must be in the Arabic one too (numbers may turn
    // into words in Arabic: 1 and 2 have their own forms, so 7 and 23 are tried).
    for (const n of [7, 23]) {
      const args = Array.from({ length: a.length }, (_, i) => n + i * 100);
      const [x, y] = [a(...args), b(...args)];
      check(ARABIC.test(y), `${path}(): is in Arabic`);
      for (const v of args) if (x.includes(String(v))) check(y.includes(String(v)), `${path}(): the Arabic shows every value`);
    }
    for (const n of [0, 1, 2, 3, 11, 103]) check(!/undefined|NaN/.test(b(n, n, n)), `${path}(${n}): no undefined`);
  }
}
compare(en, ar, "");
for (const r of RANKS) check(r.name in ar.ranks && en.ranks[r.name] === r.name, `rank ${r.name} is named in both languages`);
for (const k of Object.keys(BADGES)) check(k in ar.badges, `badge ${k} has its texts`);
check(fmtDate("en", "2026-12-23T10:00:00Z") === "23 Dec 2026", "English date");
check(/^23 ديسمبر 2026$/.test(fmtDate("ar", "2026-12-23T10:00:00Z")), `Arabic date (${fmtDate("ar", "2026-12-23T10:00:00Z")})`);

// English typed straight into a page would stay English in Arabic. The Admin page is English on purpose.
const PAGES = [
  "app/layout.tsx", "app/page.tsx", "app/not-found.tsx", "app/login/page.tsx", "app/signup/page.tsx", "app/forgot/page.tsx",
  "app/reset/page.tsx", "app/dashboard/page.tsx", "app/account/page.tsx", "app/agents/page.tsx",
  "app/agents/[agentId]/page.tsx", "app/guide/[slug]/page.tsx", "app/handler/page.tsx", "components/AuthForms.tsx",
  "components/DebriefForm.tsx", "components/BadgeDownload.tsx", "components/HandlerChat.tsx",
  "app/play/[slug]/page.tsx", "components/game/PlayMission.tsx", "components/game/Dashboards.tsx", "components/game/Terminal.tsx", "components/game/CodeEditor.tsx",
];
const ALLOWED = /^(PIA|English|404|Ctrl \+ Enter)$|test_main\.py|PIA DEBRIEF|MISSION 01 COMPLETE|DEBRIEF CODE is|K7QM|PASSED|\$ python/;
for (const page of PAGES) {
  const src = readFileSync(new URL(`../${page}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
  const jsx = src.slice(Math.max(0, src.indexOf("return (")));
  const texts = [
    ...[...jsx.matchAll(/>([^<>{}=;()]*[A-Za-z]{3,}[^<>{}=;()]*)</g)].map((m) => m[1].trim()),
    ...[...jsx.matchAll(/(?:aria-label|placeholder|title|alt)="([^"]*[A-Za-z]{3,}[^"]*)"/g)].map((m) => m[1]),
  ].filter((s) => s && !ALLOWED.test(s) && !/^XXXX/.test(s));
  check(texts.length === 0, `${page}: English typed into the page: ${texts.slice(0, 3).join(" | ")}`);
}

console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
