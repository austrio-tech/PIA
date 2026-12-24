// The rules of a level, without any drawing: what is solid, who can see whom, and the way from one square to another.

import { CELL, type Dir, type Level, type Spot } from "./levels.ts";

export const CRATE_HEIGHT = 1.25;
export const STEP: Record<Dir, [number, number]> = { n: [0, -1], s: [0, 1], e: [1, 0], w: [-1, 0] };
export const mid = (c: number) => (c + 0.5) * CELL;
export const cellOf = (m: number) => Math.floor(m / CELL);

export class World {
  readonly level: Level;
  readonly open = new Set<number>();
  readonly desks: Set<string>;

  constructor(level: Level, opened = 0) {
    this.level = level;
    for (let i = 1; i <= opened; i++) this.open.add(i);
    this.desks = new Set([...level.terminals, level.final].map((t) => `${t.x},${t.z}`));
  }

  at(x: number, z: number): string {
    return this.level.map[z]?.[x] ?? "#";
  }

  closedDoor(x: number, z: number): number {
    const n = Number(this.at(x, z));
    return n && !this.open.has(n) ? n : 0;
  }

  /** Nobody can walk here. */
  solid(x: number, z: number): boolean {
    const c = this.at(x, z);
    return c === "#" || c === "p" || c === "c" || c === "o" || this.closedDoor(x, z) > 0 || this.desks.has(`${x},${z}`);
  }

  /** Doorways, and the square just inside each one, are dark: a safe place to stand and watch the guards. */
  shelter(x: number, z: number): boolean {
    return /\d/.test(this.at(x, z)) || this.level.checkpoints.some((c) => c.x === x && c.z === z);
  }

  /** Is there a clear line between two points (metres, y up)? Crates only hide what is low enough. */
  sees(a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }): boolean {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15);
    for (let i = 1; i < n; i++) {
      const k = i / n;
      const x = cellOf(a.x + (b.x - a.x) * k);
      const z = cellOf(a.z + (b.z - a.z) * k);
      const c = this.at(x, z);
      if (c === "#" || c === "p" || c === "o") return false;
      const door = this.closedDoor(x, z);
      if (door && this.level.doors[door] !== "laser") return false;
      if (c === "c" && a.y + (b.y - a.y) * k < CRATE_HEIGHT) return false;
    }
    return true;
  }

  /** Shortest way between two squares, start left out. null when there is none. */
  route(from: Spot, to: Spot): Spot[] | null {
    const key = (s: Spot) => s.z * 1000 + s.x;
    const came = new Map<number, Spot | null>([[key(from), null]]);
    const queue: Spot[] = [from];
    for (let i = 0; i < queue.length; i++) {
      const at = queue[i];
      if (at.x === to.x && at.z === to.z) {
        const out: Spot[] = [];
        for (let s: Spot = at; came.get(key(s)); s = came.get(key(s))!) out.unshift(s);
        return out;
      }
      for (const [dx, dz] of Object.values(STEP)) {
        const next = { x: at.x + dx, z: at.z + dz };
        if (came.has(key(next)) || this.solid(next.x, next.z)) continue;
        came.set(key(next), at);
        queue.push(next);
      }
    }
    return null;
  }

  /** Slides a circle along the walls: the new position after trying to move by (dx, dz). */
  move(x: number, z: number, dx: number, dz: number, r: number): [number, number] {
    const blocked = (px: number, pz: number) => {
      for (let cz = cellOf(pz - r); cz <= cellOf(pz + r); cz++)
        for (let cx = cellOf(px - r); cx <= cellOf(px + r); cx++) {
          if (!this.solid(cx, cz)) continue;
          const nx = Math.max(cx * CELL, Math.min(px, (cx + 1) * CELL));
          const nz = Math.max(cz * CELL, Math.min(pz, (cz + 1) * CELL));
          if (Math.hypot(px - nx, pz - nz) < r) return true;
        }
      return false;
    };
    if (!blocked(x + dx, z)) x += dx;
    if (!blocked(x, z + dz)) z += dz;
    return [x, z];
  }
}

/** Where the agent stands to use a terminal. */
export const standAt = (t: Spot & { face: Dir }): Spot => ({ x: t.x + STEP[t.face][0], z: t.z + STEP[t.face][1] });
