// Which missions can be played as a game, and the building each one takes place in. This file is public:
// it holds rooms and guards, never anything about a mission's answers.
//
// Map: # wall, p pillar, c crate (hides a crouching agent), 1-9 the door that opens with that lock, . floor,
// o the open silo with the rocket: behind glass, so nobody walks there, and guards can't see across it.
// One square is CELL metres. npm run check:game walks every level to make sure it can be finished.

export const CELL = 2;

export type Spot = { x: number; z: number };
export type Dir = "n" | "s" | "e" | "w";
export type Terminal = Spot & { lock: number; face: Dir; wrist?: boolean }; // face: the side the agent stands on; wrist: no desk, the door itself (x, z) is hacked with the arm screen
// A round starts at path[0], also after a catch. Start and direction were picked with _instructor/game_lab/play_test/search.mjs, so that leaving the door soon mostly works.
export type Guard = { path: Spot[]; speed?: number; leavesAfter?: number; leavesTo?: Spot };
/** How well the building is guarded, against "normal". It never touches the Python tasks or the points. */
export const DIFFICULTY = {
  easy: { speed: 0.82, sight: 0.8, notice: 0.6, hears: 4.5, compass: true },
  normal: { speed: 1, sight: 1, notice: 1, hears: 6.5, compass: true },
  hard: { speed: 1.18, sight: 1.15, notice: 1.45, hears: 9, compass: false },
};
export type Difficulty = keyof typeof DIFFICULTY;
export type Camera = Spot & { yaw: number; sweep: number; offAfter?: number };
export type DoorKind = "slide" | "laser" | "vault" | "blast";
/** The parts of the rocket in the silo, and what each station that says GO adds to it. */
export type RocketPart = "fuel" | "antenna" | "cabin" | "stages" | "clock" | "nose" | "fins";
export type Level = {
  slug: string;
  signs: { lock: string; done: string; console: string }; // on the terminals
  look?: { wall: string; panel: string; stripe: string; uniforms: number[] };
  rocket?: Record<number, RocketPart>; // lock -> part; needs a silo (o) on the map
  training?: boolean; // caught = show your card and get a warning
  printer?: Spot & { face: Dir }; // prints the agent card when lock 1 opens
  map: string[];
  start: Spot & { yaw: number };
  checkpoints: (Spot & { yaw: number })[]; // [n]: just inside room n, behind door n. Caught in a room = back here
  terminals: Terminal[];
  final: Terminal; // lock: 0. Runs main.py on the big screen
  screen: Spot & { face: Dir; width: number; height: number };
  doors: Record<number, DoorKind>;
  guards: Guard[];
  cameras: Camera[];
  lamps: (Spot & { color?: number })[];
  wires?: Spot & { face: Dir; lock: number }; // two crossed cables that untangle when the lock opens
};

// yaw: 0 looks north (up on the map), then turns left: PI/2 west, PI south, -PI/2 east.
const N = 0, W = Math.PI / 2, S = Math.PI, E = -Math.PI / 2;

const VAULT: Level = {
  slug: "01_variables_and_data_types",
  signs: { lock: "LOCK", done: "OPEN", console: "MAIN CONSOLE" },
  training: true,
  printer: { x: 6, z: 15, face: "s" },
  map: [
    "############################",
    "#.................#........#",
    "#..cc..p....p..cc.#........#",
    "#......p....p.....7........#",
    "#.................#........#",
    "#..cc..p....p.....#........#",
    "#.................#........#",
    "###6########################",
    "#........#........#........#",
    "#..cc....#..cc....#....cc..#",
    "#........#......c.4........#",
    "#..c..c..5..c.....#..c...c.#",
    "#.....c..#..c...c.#..c.....#",
    "#........#........#........#",
    "########################3###",
    "#........#........#........#",
    "#..cc....#..cc..c.#..cc..c.#",
    "#........1........#........#",
    "#.....c..#..c..c..#.c...c..#",
    "#........#..c..c..2........#",
    "#........#........#........#",
    "############################",
  ],
  start: { x: 2, z: 19, yaw: -0.8 },
  checkpoints: [
    { x: 2, z: 19, yaw: -0.8 },
    { x: 10, z: 17, yaw: E },
    { x: 19, z: 19, yaw: E },
    { x: 24, z: 13, yaw: N },
    { x: 17, z: 10, yaw: W },
    { x: 8, z: 11, yaw: W },
    { x: 3, z: 6, yaw: N },
    { x: 19, z: 3, yaw: E },
  ],
  terminals: [
    { lock: 1, x: 7, z: 15, face: "s" },
    { lock: 2, x: 15, z: 15, face: "s" },
    { lock: 3, x: 24, z: 14, face: "s", wrist: true },
    { lock: 4, x: 18, z: 10, face: "e", wrist: true },
    { lock: 5, x: 10, z: 13, face: "n" },
    { lock: 6, x: 3, z: 7, face: "s", wrist: true },
    { lock: 7, x: 17, z: 6, face: "n" },
  ],
  final: { lock: 0, x: 23, z: 3, face: "w" },
  screen: { x: 26, z: 3, face: "w", width: 7.2, height: 3.1 },
  doors: { 1: "slide", 2: "laser", 3: "slide", 4: "slide", 5: "slide", 6: "slide", 7: "vault" },
  // Everyone starts where the room can be crossed some 2 to 12 seconds after the agent arrives: time to look first.
  guards: [
    { path: [{ x: 14, z: 17 }, { x: 14, z: 20 }, { x: 17, z: 20 }, { x: 17, z: 17 }] },
    { path: [{ x: 20, z: 10 }, { x: 20, z: 8 }, { x: 26, z: 8 }, { x: 26, z: 10 }] },
    { path: [{ x: 11, z: 8 }, { x: 11, z: 13 }, { x: 15, z: 13 }, { x: 15, z: 8 }] },
    { path: [{ x: 7, z: 8 }, { x: 2, z: 8 }, { x: 2, z: 10 }, { x: 7, z: 10 }], leavesAfter: 6, leavesTo: { x: 10, z: 11 } },
    { path: [{ x: 10, z: 6 }, { x: 10, z: 1 }, { x: 5, z: 1 }, { x: 5, z: 6 }] },
    { path: [{ x: 14, z: 1 }, { x: 14, z: 5 }, { x: 17, z: 5 }, { x: 17, z: 1 }], speed: 1.05 },
  ],
  cameras: [
    { x: 26, z: 15, yaw: S - 0.6, sweep: 0.8, offAfter: 3 }, // looks south-west over the crates, until lock 3 is open
    { x: 1, z: 1, yaw: S + 0.75, sweep: 0.55 }, // looks south-east down the hall
  ],
  lamps: [
    { x: 3, z: 17 }, { x: 7, z: 17 },
    { x: 11, z: 17 }, { x: 15, z: 18 },
    { x: 21, z: 17 }, { x: 25, z: 18 },
    { x: 24, z: 11 }, { x: 20, z: 9 },
    { x: 15, z: 10, color: 0xff7a5c }, { x: 11, z: 11, color: 0xff7a5c },
    { x: 6, z: 9 }, { x: 2, z: 11 },
    { x: 3, z: 4 }, { x: 9, z: 3 }, { x: 14, z: 4 },
    { x: 21, z: 2, color: 0xffd27a }, { x: 24, z: 5, color: 0xffd27a },
  ],
  wires: { x: 13, z: 13, face: "n", lock: 5 },
};

// Eight rooms in a ring around the silo. The agent goes round it once, and the rocket grows in the middle.
const LAUNCH: Level = {
  slug: "02_numeric_types",
  signs: { lock: "STATION", done: "GO", console: "LAUNCH CONSOLE" },
  look: { wall: "#7b7f80", panel: "#4a4f55", stripe: "#d9622b", uniforms: [0x6b5236, 0x3e464d, 0x565a38] },
  rocket: { 1: "fuel", 2: "antenna", 3: "cabin", 4: "stages", 5: "clock", 6: "nose", 7: "fins" },
  map: [
    "############################",
    "#........#........#........#",
    "#..cc....#...cc...#.c...c..#",
    "#........#........5........#",
    "#.c..c...6.c....c.#..cc....#",
    "#........#........#......c.#",
    "#....c...#........#........#",
    "##7########......#####4#####",
    "#........##......##........#",
    "#..........oooooo....c.....#",
    "#..........oooooo..c....c..#",
    "#..........oooooo....c.....#",
    "#......c...oooooo......c...#",
    "#........##......##........#",
    "###########......#######3###",
    "#........#........#........#",
    "#...c....1........#...cc...#",
    "#........#..cc....#........#",
    "#.cc..c..#......c.#.c....c.#",
    "#........#........2..c.....#",
    "#........#..c.....#........#",
    "############################",
  ],
  start: { x: 2, z: 16, yaw: E },
  checkpoints: [
    { x: 2, z: 16, yaw: E },
    { x: 10, z: 16, yaw: E },
    { x: 19, z: 19, yaw: E },
    { x: 24, z: 13, yaw: N },
    { x: 22, z: 6, yaw: N },
    { x: 17, z: 3, yaw: W },
    { x: 8, z: 4, yaw: W },
    { x: 2, z: 8, yaw: S },
  ],
  terminals: [
    { lock: 1, x: 5, z: 20, face: "n" },
    { lock: 2, x: 14, z: 13, face: "s" }, // 2, 4 and 6 stand at the glass, with the rocket behind them
    { lock: 3, x: 24, z: 14, face: "s", wrist: true },
    { lock: 4, x: 17, z: 11, face: "e" },
    { lock: 5, x: 18, z: 3, face: "e", wrist: true },
    { lock: 6, x: 13, z: 8, face: "n" },
    { lock: 7, x: 2, z: 7, face: "n", wrist: true },
  ],
  final: { lock: 0, x: 3, z: 10, face: "e" },
  screen: { x: 1, z: 10, face: "e", width: 7.2, height: 3.1 },
  doors: { 1: "slide", 2: "blast", 3: "slide", 4: "blast", 5: "laser", 6: "slide", 7: "blast" },
  guards: [
    { path: [{ x: 16, z: 19 }, { x: 16, z: 15 }, { x: 11, z: 15 }, { x: 11, z: 19 }] },
    { path: [{ x: 21, z: 20 }, { x: 25, z: 20 }, { x: 25, z: 17 }, { x: 21, z: 17 }], leavesAfter: 3, leavesTo: { x: 26, z: 15 } },
    { path: [{ x: 20, z: 8 }, { x: 25, z: 8 }, { x: 25, z: 12 }, { x: 20, z: 12 }] },
    { path: [{ x: 21, z: 3 }, { x: 21, z: 1 }, { x: 25, z: 1 }, { x: 25, z: 3 }] },
    { path: [{ x: 16, z: 6 }, { x: 11, z: 6 }, { x: 11, z: 1 }, { x: 16, z: 1 }] },
    { path: [{ x: 7, z: 1 }, { x: 3, z: 1 }, { x: 3, z: 5 }, { x: 7, z: 5 }], speed: 1.1 },
  ],
  cameras: [{ x: 10, z: 1, yaw: S + 0.75, sweep: 0.5, offAfter: 6 }], // the alarms go quiet with station 6
  lamps: [
    { x: 3, z: 17 }, { x: 7, z: 18 },
    { x: 12, z: 18 }, { x: 15, z: 16 },
    { x: 21, z: 17 }, { x: 25, z: 18 },
    { x: 24, z: 9 }, { x: 21, z: 12 },
    { x: 21, z: 4, color: 0xffbf94 }, { x: 25, z: 3, color: 0xffbf94 },
    { x: 15, z: 3 }, { x: 12, z: 5 },
    { x: 6, z: 2 }, { x: 3, z: 5 },
    { x: 3, z: 9, color: 0xa8d8ff }, { x: 7, z: 12, color: 0xa8d8ff },
  ],
};

const LEVELS: Record<string, Level> = { [VAULT.slug]: VAULT, [LAUNCH.slug]: LAUNCH };

export const levelFor = (slug: string): Level | null => (Object.hasOwn(LEVELS, slug) ? LEVELS[slug] : null);
export const allLevels = () => Object.values(LEVELS);
