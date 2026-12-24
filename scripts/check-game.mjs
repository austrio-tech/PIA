// Walks every game level: the map is closed, each terminal can be reached with only the earlier locks open (and no
// later one can), guards can walk their rounds, and nobody starts inside a wall or in a guard's face.
//
//   npm run check:game

import { allLevels, CELL } from "../lib/game/levels.ts";
import { partsOf } from "../lib/game/mainFile.ts";
import { mid, standAt, World } from "../lib/game/world.ts";

let passes = 0;
let failures = 0;
const check = (ok, what) => {
  if (ok) return passes++;
  failures++;
  console.log(`  FAIL  ${what}`);
};

for (const level of allLevels()) {
  const name = level.slug;
  const w = level.map[0].length;
  check(level.map.every((r) => r.length === w), `${name}: every row is as wide as the first`);
  check([level.map[0], level.map.at(-1)].every((r) => /^#+$/.test(r)) && level.map.every((r) => /^#.*#$/.test(r)), `${name}: walls all around`);
  const doors = [...level.map.join("")].filter((c) => /\d/.test(c)).map(Number).sort();
  check(doors.join() === level.terminals.map((t) => t.lock).join(), `${name}: one door and one terminal per lock`);
  check(level.checkpoints.length === level.terminals.length + 1, `${name}: a checkpoint for every door`);
  check(doors.every((d) => level.doors[d]), `${name}: every door has a kind`);
  for (let opened = 0; opened <= level.terminals.length; opened++) {
    const world = new World(level, opened);
    const from = level.checkpoints[opened];
    check(!world.solid(from.x, from.z), `${name}: checkpoint ${opened} is on the floor`);
    const next = level.terminals[opened] ?? level.final;
    check(world.route(from, standAt(next)), `${name}: with ${opened} open, terminal ${next.lock || "final"} can be reached`);
    for (const later of [...level.terminals.slice(opened + 1), ...(opened < level.terminals.length ? [level.final] : [])])
      check(!world.route(from, standAt(later)), `${name}: with ${opened} open, terminal ${later.lock || "final"} is out of reach`);
    level.guards.forEach((g, i) => {
      if (g.leavesAfter && opened >= g.leavesAfter) return;
      g.path.forEach((p, k) => {
        check(!world.solid(p.x, p.z), `${name}: guard ${i + 1} stop ${k + 1} is on the floor`);
        check(world.route(p, g.path[(k + 1) % g.path.length]), `${name}: guard ${i + 1} can walk from stop ${k + 1}`);
      });
      const a = { x: mid(g.path[0].x), y: 1.7, z: mid(g.path[0].z) };
      const b = { x: mid(from.x), y: 1.6, z: mid(from.z) };
      check(Math.hypot(a.x - b.x, a.z - b.z) > 1.5 * CELL || !world.sees(a, b), `${name}: guard ${i + 1} doesn't start next to checkpoint ${opened}`);
    });
  }
  for (const c of [...level.cameras, ...level.lamps]) check(!"#po".includes(new World(level).at(c.x, c.z)), `${name}: camera or lamp at ${c.x},${c.z} isn't in a wall`);
}
for (const level of allLevels()) {
  const silo = level.map.join("").includes("o");
  check(silo === !!level.rocket, `${level.slug}: a silo and a rocket go together`);
  if (level.rocket) check(level.terminals.every((t) => level.rocket[t.lock]), `${level.slug}: every station adds a part to the rocket`);
}
// main.py is cut at its own headers. The parts together must be the whole file, whatever they are called.
for (const word of ["LOCK", "STATION"]) {
  const line = `# ${"-".repeat(69)}\n`;
  const file = `# ${"=".repeat(69)}\n#   TOOLKIT\n${word === "STATION" ? `${line}# STEP 0: NAME\n${line}n = ...\n` : ""}${line}# ${word} 1: ONE\n${line}a = ...\n${line}# ${word} 2: TWO\n${line}b = ...\n# ${"=".repeat(69)}\n#   MISSION CONTROL\n`;
  const parts = partsOf(file);
  check(parts.map((p) => p.lock).join() === "1,2" && parts[0].end === parts[1].start, `${word}: cut into parts 1 and 2`);
  check(file.slice(parts[0].start, parts[0].end).includes("a = ...") && file.slice(0, parts[0].start).search(/n = /) === -1, `${word}: a step 0 belongs to part 1`);
}
console.log(`${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
