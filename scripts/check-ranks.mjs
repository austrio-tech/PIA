// Checks the rank ladder (lib/progress.ts): the rule itself, then the SQL that feeds it, on a throwaway
// in-memory database (never the live one).
//
//   node scripts/check-ranks.mjs

import { PGlite } from "@electric-sql/pglite";
import { STANDING_SQL, boardStanding, buildBoard, rankFor } from "../lib/progress.ts";
import { TIERS, pointsFor } from "../lib/difficulty.ts";

let failures = 0;
let passes = 0;
function check(got, want, what) {
  if (JSON.stringify(got) === JSON.stringify(want)) return passes++;
  failures++;
  console.log(`  FAIL  ${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`);
}

/** A board with total missions per level, the first `done` of them finished: { beginner: [done, total], ... } */
function board(levels) {
  let id = 0;
  const rows = Object.entries(levels).flatMap(([difficulty, [done, total]]) =>
    Array.from({ length: total }, (_, i) => ({
      id: ++id, slug: `${id}_x`, number: id, title: "", topic: "", teaser: "", difficulty,
      published_at: null, completed_at: i < done ? "2026-01-01" : null, first_at: null,
    })),
  );
  return buildBoard(rows, true);
}
const rank = (levels, kept = []) => rankFor(boardStanding(board(levels), kept));
const all = (n) => Object.fromEntries(TIERS.map((t) => [t.key, [n, n]]));

check(rank({}).name, "Recruit", "nothing done");
check([1, 3, 6, 7].map((n) => rank({ beginner: [n, 14] }).name), ["Cadet", "Field Agent", "Special Agent", "Special Agent"], "the first ranks are unchanged");
check(rank({ ...all(1), beginner: [0, 14] }).name, "Special Agent", "only the five harder missions");
check(rank({ beginner: [14, 14] }).name, "Special Agent", "all 14 Beginner missions");
check(rank({ ...all(1), beginner: [14, 14] }).name, "Senior Agent", "all 19 missions of today");
check(rank({ beginner: [30, 30] }).name, "Senior Agent", "30 Beginner missions");
check(rank({ ...all(30), beginner: [0, 30] }).name, "Ghost", "everything except Beginner");
check(rank(all(30)).name, "Legend", "the full course");
check(rank(all(30)).next, null, "nothing after Legend");
check(rank(all(30)).pct, 100, "a full bar at the top");
check(rank({ ...all(30), veteran: [29, 30] }).name, "Spymaster", "one Veteran mission short");
check(rank({ ...all(40), hacker: [39, 40] }).name, "Ghost", "one Hacker mission short, with points to spare");
check(rank({ ...all(40), veteran: [39, 40] }).name, "Spymaster", "Legend needs Ghost's Veteran missions too");
check(rank({ hacker: [80, 80] }).name, "Spymaster", "points alone never reach Ghost (no Veteran mission live)");
const short = rank({ ...all(30), veteran: [10, 30], hacker: [0, 30] });
check(short.next, { name: "Ghost", at: 4500, pointsToGo: 1200, missions: [{ key: "veteran", tier: "Veteran", done: 10, total: 30 }] }, "what Ghost still needs");
check(rank({ ...all(31), hacker: [30, 31] }, ["Legend"]).name, "Legend", "a mission added after the promotion");
check(rank({ beginner: [1, 14] }, ["Cadet", "Old Name"]).name, "Cadet", "an unknown old rank is ignored");
check(rank({ beginner: [2, 14] }, ["Spymaster"]).pct, 0, "a kept rank never shows a negative bar");

// The SQL gives the same standing as the board.
const db = new PGlite();
await db.exec(`
  create table users (id int primary key);
  create table lessons (id int primary key, difficulty text, published boolean);
  create table completions (user_id int, lesson_id int);
  create table rank_ups (user_id int, rank text);
  insert into users values (1), (2);
  insert into lessons values (1,'beginner',true),(2,'beginner',true),(3,'veteran',true),(4,'veteran',false),(5,'hacker',true);
  insert into completions values (1,1),(1,3),(2,5);
  insert into rank_ups values (1,'Cadet'),(1,'Cadet'),(1,'Special Agent');`);
const { rows } = await db.query(`select u.id, ${STANDING_SQL} from users u order by u.id`);
check(rows[0].points, pointsFor("beginner") + pointsFor("veteran"), "SQL: points");
check(rows[0].cleared.veteran, [1, 1], "SQL: a hidden mission isn't needed");
check(rows[0].cleared.beginner, [1, 2], "SQL: done of total");
check(rows[0].kept, ["Cadet", "Special Agent"], "SQL: kept ranks");
check(rows[1].kept, [], "SQL: no promotions");
check([rankFor(rows[0]).name, rankFor(rows[1]).name], ["Special Agent", "Special Agent"], "SQL: ranks");

console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
