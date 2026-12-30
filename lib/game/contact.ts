// The soft dark rim where things stand on the floor: along the walls, around crates, pillars and desks, and under people. Lamps and
// torches alone don't make it on a small graphics chip, and without it everything seems to float. Worked out once, one drawing call.

import * as THREE from "three";
import { CELL, type Dir, type Level } from "./levels.ts";
import { mid, STEP } from "./world.ts";

const DARK = 0.62;
const material = () => new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });

/** Strips that fade out: each row is one line of points with how dark it is there, and the next row lies further out. */
class Strips {
  private at: number[] = [];
  private tone: number[] = [];
  private index: number[] = [];
  add(rows: { points: [number, number][]; dark: number }[]) {
    const first = this.at.length / 3;
    const n = rows[0].points.length;
    for (const r of rows) for (const [x, z] of r.points) this.at.push(x, 0, z), this.tone.push(1, 1, 1, r.dark);
    for (let r = 0; r + 1 < rows.length; r++)
      for (let i = 0; i + 1 < n; i++) {
        const a = first + r * n + i;
        this.index.push(a, a + 1, a + n, a + 1, a + n + 1, a + n);
      }
  }
  mesh() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.tone, 4));
    g.setIndex(this.index);
    const m = new THREE.Mesh(g, Object.assign(material(), { side: THREE.DoubleSide }));
    m.position.y = 0.005;
    return m;
  }
}
/** Darkest at the edge, then quickly less. */
const FALL = [[0, 1], [0.18, 0.55], [0.5, 0.18], [1, 0]] as const;

export function contact(level: Level) {
  const s = new Strips();
  const { map } = level;
  /** Around a box that is turned by `yaw`; `under`: how dark it is below it. */
  const box = (x: number, z: number, w: number, d: number, yaw: number, wide: number, under = 0) => {
    const [c, n] = [Math.cos(yaw), Math.sin(yaw)];
    const round = (e: number) => ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).flatMap(([a, b], i): [number, number][] => // corners a little round
      [0, 0.5, 1].map((k): [number, number] => {
        const t = ((i + k) * Math.PI) / 2 + Math.PI;
        const [px, pz] = [(a * w) / 2 + Math.cos(t) * e, (b * d) / 2 + Math.sin(t) * e];
        return [x + c * px + n * pz, z - n * px + c * pz];
      }));
    const ring = (e: number) => ((p) => [...p, p[0]])(round(e));
    s.add(FALL.map(([k, dark]) => ({ points: ring(k * wide), dark: dark * DARK })));
    if (under) s.add([{ points: ring(0), dark: under }, { points: ring(0).map((): [number, number] => [x, z]), dark: under }]);
  };
  map.forEach((row, z) => [...row].forEach((c, x) => {
    if (c === "#" || c === "o") return;
    if (c === "c") box(mid(x), mid(z), CELL * 0.86, CELL * 0.86, ((x * 7 + z * 3) % 5) * 0.04 - 0.08, 0.5);
    if (c === "p") s.add(FALL.map(([k, dark]) => ({ points: Array.from({ length: 29 }, (_, i): [number, number] => [mid(x) + Math.cos((i / 14) * Math.PI) * (0.74 + k * 0.5), mid(z) + Math.sin((i / 14) * Math.PI) * (0.74 + k * 0.5)]), dark: dark * DARK })));
    for (const [dx, dz] of Object.values(STEP)) {
      if (map[z + dz]?.[x + dx] !== "#") continue;
      const line = (k: number): [number, number][] => [-1, 1].map((e) => [mid(x) + dx * (CELL / 2 - k) + dz * e * (CELL / 2), mid(z) + dz * (CELL / 2 - k) + dx * e * (CELL / 2)]);
      s.add(FALL.map(([k, dark]) => ({ points: line(k * 0.7), dark: dark * DARK * 0.85 })));
    }
  }));
  const turned = (d: Dir) => (d === "e" || d === "w" ? Math.PI / 2 : 0);
  for (const t of [...level.terminals.filter((t) => !t.wrist), level.final]) box(mid(t.x) + STEP[t.face][0] * 0.1, mid(t.z) + STEP[t.face][1] * 0.1, 1.2, 0.65, turned(t.face), 0.45, 0.5);
  if (level.printer) box(mid(level.printer.x), mid(level.printer.z), 0.8, 0.6, turned(level.printer.face), 0.4);
  return s.mesh();
}

/** Under somebody's feet. */
export function footShadow() {
  const g = new THREE.CircleGeometry(0.46, 24).rotateX(-Math.PI / 2);
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position.count }, (_, i) => [1, 1, 1, i ? 0 : 0.75]).flat(), 4));
  const m = new THREE.Mesh(g, material());
  m.position.y = 0.007;
  return m;
}
