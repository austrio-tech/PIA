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
  private rooms = new Map<string, number>(); // square -> the room it is in; doorways belong to none

  constructor(level: Level, opened = 0) {
    this.level = level;
    for (let i = 1; i <= opened; i++) this.open.add(i);
    this.desks = new Set([...level.terminals.filter((t) => !t.wrist), level.final, ...(level.printer ? [level.printer] : [])].map((t) => `${t.x},${t.z}`));
    level.checkpoints.forEach((start, room) => {
      const queue: Spot[] = [start];
      for (const at of queue) {
        const key = `${at.x},${at.z}`;
        if (this.rooms.has(key) || /[#\do]/.test(this.at(at.x, at.z))) continue;
        this.rooms.set(key, room);
        for (const [dx, dz] of Object.values(STEP)) queue.push({ x: at.x + dx, z: at.z + dz });
      }
    });
  }

  /** Which room a square is in: 0 is where the mission starts, n is the one behind door n. null in a doorway or a wall. */
  room(x: number, z: number): number | null {
    return this.rooms.get(`${x},${z}`) ?? null;
  }

  /** How far light gets from (x, z) metres along (dx, dz) (length 1) before a wall, a pillar or a closed door stops it. */
  reach(x: number, z: number, dx: number, dz: number, max: number): number {
    let cx = cellOf(x), cz = cellOf(z);
    const [sx, sz] = [Math.sign(dx), Math.sign(dz)];
    const next = (p: number, c: number, d: number) => (d > 0 ? (c + 1) * CELL - p : d < 0 ? c * CELL - p : Infinity) / (d || 1);
    let tx = next(x, cx, dx), tz = next(z, cz, dz);
    for (;;) {
      const t = Math.min(tx, tz);
      if (t >= max) return max;
      if (tx < tz) (cx += sx), (tx += CELL / Math.abs(dx));
      else (cz += sz), (tz += CELL / Math.abs(dz));
      const door = this.closedDoor(cx, cz);
      if (/[#po]/.test(this.at(cx, cz)) || (door && this.level.doors[door] !== "laser")) return Math.max(0, t);
    }
  }

  /** Can (x, z) in metres be the place of an eye that sees square (cx, cz), or one next to it? One answer for all squares; null from inside a wall. */
  inSight(x: number, z: number): ((cx: number, cz: number) => boolean) | null {
    if (this.at(cellOf(x), cellOf(z)) === "#") return null;
    const wide = this.level.map[0].length;
    const tall = this.level.map.length;
    const stops = this.level.map.flatMap((row, cz) => [...row].map((c, cx) => {
      const door = this.closedDoor(cx, cz);
      return c === "#" || (door > 0 && this.level.doors[door] !== "laser"); // past pillars, crates and the silo's glass
    }));
    const seen = new Uint8Array(wide * tall);
    for (let i = 0; i < 480; i++) {
      const [dx, dz] = [Math.cos(((i + 0.5) / 240) * Math.PI), Math.sin(((i + 0.5) / 240) * Math.PI)];
      let cx = cellOf(x), cz = cellOf(z);
      const [sx, sz, stepX, stepZ] = [Math.sign(dx), Math.sign(dz), CELL / Math.abs(dx), CELL / Math.abs(dz)];
      let tx = ((dx > 0 ? (cx + 1) * CELL : cx * CELL) - x) / dx, tz = ((dz > 0 ? (cz + 1) * CELL : cz * CELL) - z) / dz;
      while (cx >= 0 && cz >= 0 && cx < wide && cz < tall) {
        seen[cz * wide + cx] = 1;
        if (stops[cz * wide + cx]) break;
        if (tx < tz) (cx += sx), (tx += stepX);
        else (cz += sz), (tz += stepZ);
      }
    }
    return (cx, cz) => {
      for (let b = -1; b <= 1; b++)
        for (let a = -1; a <= 1; a++) {
          const k = (cz + b) * wide + cx + a;
          if (cx + a >= 0 && cx + a < wide && seen[k] && (!stops[k] || (!a && !b))) return true;
        }
      return false;
    };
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
