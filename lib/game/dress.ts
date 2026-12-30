// What makes a room look used: pipes and a cable tray along the walls, steel beams, an air duct, switch cabinets, fire
// extinguishers, hose boxes, notices, clocks, striped thresholds. Only looks: nothing here blocks a step or a view, and it
// stays off the walls where terminals, screens and cameras are. One mesh per room, with the colours in the corners.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CELL, type Dir, type Level } from "./levels.ts";
import { toTexture } from "./textures.ts";
import { mid, STEP, type World } from "./world.ts";

const SIGNS = ["AUTHORISED|STAFF ONLY", "DANGER|HIGH VOLTAGE", "CCTV|IN OPERATION", "KEEP|CLEAR", "NO|SMOKING", "EXIT|PLAN"];

/** Six notices on one picture, two rows of three. */
function notices() {
  const c = document.createElement("canvas");
  [c.width, c.height] = [768, 384];
  const g = c.getContext("2d")!;
  SIGNS.forEach((text, i) => {
    const [x, y] = [(i % 3) * 256, Math.floor(i / 3) * 192];
    const warn = i === 1;
    g.fillStyle = warn ? "#c9a227" : i === 5 ? "#c7cdd0" : "#b9bec2";
    g.fillRect(x, y, 256, 192);
    g.fillStyle = warn ? "#1a1a14" : i === 5 ? "#1f6b45" : i === 4 ? "#9c2b22" : "#1f4f80";
    g.fillRect(x + 8, y + 8, 240, 62);
    g.fillStyle = warn ? "#e8c53a" : "#eef2f4";
    g.textAlign = "center";
    g.textBaseline = "middle";
    const [top, low] = text.split("|");
    g.font = "800 34px Arial, sans-serif";
    g.fillText(top, x + 128, y + 41, 226);
    g.fillStyle = "#15191c";
    if (i === 5) { // a little map of nowhere in particular
      g.strokeStyle = "#2c3338";
      g.lineWidth = 4;
      for (const [a, b, w, h] of [[24, 84, 66, 44], [90, 84, 66, 44], [156, 84, 72, 92], [24, 128, 132, 48]]) g.strokeRect(x + a, y + b, w, h);
      g.fillStyle = "#1f9b5a";
      g.fillRect(x + 100, y + 146, 60, 8);
    } else {
      g.font = "800 38px Arial, sans-serif";
      g.fillText(low, x + 128, y + 112, 226);
      for (let k = 0; k < 3; k++) (g.fillStyle = "rgba(30,36,40,.45)"), g.fillRect(x + 40 + k * 8, y + 146 + k * 12, 176 - k * 16, 4);
    }
    g.fillStyle = "rgba(60,45,20,.12)"; // old
    for (let k = 0; k < 60; k++) g.fillRect(x + Math.random() * 250, y + Math.random() * 188, 2 + Math.random() * 14, 2);
  });
  return toTexture(c);
}

export function dress(level: Level, world: World, wall: number, scene: THREE.Scene) {
  const { map } = level;
  const accent = new THREE.Color(level.look?.stripe ?? "#c08a2a").getHex();
  const C = { pipe: 0x6d767e, steel: 0x434b53, dark: 0x22282e, light: 0x8f989f, red: 0x9c2418, accent, black: 0x0c0e10, yellow: 0xb98f1e };
  const rooms: THREE.BufferGeometry[][] = Array.from({ length: 8 }, () => []);
  const [signs, lamps]: THREE.BufferGeometry[][] = [[], []];
  const open = (x: number, z: number) => map[z]?.[x] !== undefined && map[z][x] !== "#" && map[z][x] !== "o" && !/\d/.test(map[z][x]);

  const add = (room: number | null, g: THREE.BufferGeometry, color: number, at: THREE.Matrix4) => {
    const flat = g.index ? g.toNonIndexed() : g;
    flat.deleteAttribute("uv");
    const c = new THREE.Color(color);
    flat.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: flat.attributes.position.count }, () => [c.r, c.g, c.b]).flat(), 3));
    if (room !== null) rooms[room]?.push(flat.applyMatrix4(at));
  };

  // Everything special keeps its wall for itself.
  const busy: { x: number; z: number; r: number }[] = [
    ...level.terminals.map((t) => ({ ...t, r: 1 })), { ...level.final, r: 1 }, { ...level.screen, r: 2 }, ...level.cameras.map((c) => ({ ...c, r: 1 })),
    ...(level.wires ? [{ ...level.wires, r: 3 }] : []), ...(level.printer ? [{ ...level.printer, r: 1 }] : []),
  ];
  map.forEach((row, z) => [...row].forEach((c, x) => void (/\d/.test(c) && busy.push({ x, z, r: 1 }))));
  const free = (x: number, z: number) => !busy.some((b) => Math.max(Math.abs(b.x - x), Math.abs(b.z - z)) <= b.r);

  map.forEach((row, z) => [...row].forEach((c, x) => {
    if (!open(x, z)) return;
    const room = world.room(x, z);
    if (room === null) return;
    for (const d of Object.keys(STEP) as Dir[]) {
      const [dx, dz] = STEP[d];
      const next = map[z + dz]?.[x + dx];
      if (next !== "#" || Math.max(Math.abs(x - level.screen.x), Math.abs(z - level.screen.z)) < 2) continue; // the big screen's own wall
      // In front of this piece of wall: x along it, y up, z away from it.
      const at = new THREE.Matrix4().makeRotationY(Math.atan2(-dx, -dz)).setPosition(mid(x) + (dx * CELL) / 2, 0, mid(z) + (dz * CELL) / 2);
      const box = (w: number, h: number, t: number, px: number, py: number, pz: number, color: number) => add(room, new THREE.BoxGeometry(w, h, t).translate(px, py, pz + t / 2), color, at);
      const rod = (r: number, len: number, px: number, py: number, pz: number, color: number, up = false) => add(room, up ? new THREE.CylinderGeometry(r, r, len, 10, 1, true).translate(px, py, pz) : new THREE.CylinderGeometry(r, r, len, 10, 1, true).rotateZ(Math.PI / 2).translate(px, py, pz), color, at);
      const long = d === "n" || d === "s"; // pipes on these walls, the cable tray on the others
      const h = (x * 31 + z * 17 + (dx + 2) * 7 + (dz + 2) * 3) % 13;
      if (long) {
        rod(0.055, CELL, 0, wall - 0.24, 0.12, C.pipe);
        rod(0.035, CELL, 0, wall - 0.38, 0.1, C.accent);
        box(0.05, 0.3, 0.2, 0, wall - 0.31, 0, C.steel);
        for (const s of [-0.6, 0.6]) if ((x + z) % 3 === 0) rod(0.075, 0.07, s, wall - 0.24, 0.12, C.light);
      } else {
        box(CELL, 0.03, 0.26, 0, wall - 0.36, 0, C.steel);
        box(CELL, 0.07, 0.015, 0, wall - 0.34, 0.25, C.steel);
        for (const [n, r, tone] of [[0.05, 0.022, C.black], [0.1, 0.018, C.red], [0.15, 0.025, C.black], [0.2, 0.016, C.accent]] as const) rod(r, CELL, 0, wall - 0.32, n, tone);
        box(0.04, 0.34, 0.24, 0, wall - 0.35, 0, C.dark);
      }
      if (map[z][x] !== "." || !free(x, z)) continue;
      if (h === 1 || h === 8) { // a switch cabinet, its cables going up
        box(0.9, 1.35, 0.2, 0, 1.35, 0, C.light);
        box(0.8, 1.23, 0.012, 0, 1.35, 0.2, C.pipe);
        box(0.05, 0.16, 0.03, 0.32, 1.35, 0.21, C.black);
        for (let i = 0; i < 4; i++) box(0.36, 0.014, 0.008, -0.1, 0.86 + i * 0.045, 0.212, C.dark);
        for (const s of [-0.22, 0, 0.2]) rod(0.022, wall - 2.45, s, (wall + 1.65) / 2, 0.07, C.dark, true);
        for (let i = 0; i < 3; i++) lamps.push(new THREE.BoxGeometry(0.035, 0.035, 0.01).toNonIndexed().translate(-0.28 + i * 0.09, 1.86, 0.217).applyMatrix4(at));
      } else if (h === 3) { // a fire extinguisher under its board
        box(0.34, 0.8, 0.015, 0, 1.15, 0, C.light);
        rod(0.085, 0.5, 0, 1, 0.12, C.red, true);
        add(room, new THREE.SphereGeometry(0.085, 12, 8).translate(0, 1.25, 0.12), C.red, at);
        rod(0.025, 0.1, 0, 1.36, 0.12, C.black, true);
        box(0.13, 0.03, 0.05, 0.03, 1.4, 0.1, C.black);
        box(0.02, 0.34, 0.02, 0.1, 1.2, 0.13, C.black);
        box(0.2, 0.03, 0.12, 0, 0.74, 0.03, C.steel);
      } else if (h === 5) { // a hose behind a red door
        box(0.75, 0.75, 0.18, 0, 1.3, 0, C.red);
        box(0.6, 0.6, 0.01, 0, 1.3, 0.18, 0x7a1c12);
        for (const r of [0.22, 0.16, 0.1]) add(room, new THREE.TorusGeometry(r, 0.022, 6, 20).translate(0, 1.3, 0.2), C.light, at);
        rod(0.04, 1, -0.28, 0.45, 0.09, C.red, true);
      } else if (h === 6 || h === 10 || h === 0) { // a notice
        const i = (x * 5 + z * 3) % 6;
        const g = new THREE.PlaneGeometry(0.72, 0.54);
        const uv = g.attributes.uv;
        for (let k = 0; k < 4; k++) uv.setXY(k, ((i % 3) + uv.getX(k)) / 3, (1 - Math.floor(i / 3) + uv.getY(k)) / 2);
        signs.push(g.translate(0, 1.78, 0.025).applyMatrix4(at));
        box(0.76, 0.58, 0.018, 0, 1.78, 0, C.dark);
      } else if (h === 11) { // pipes from the floor to the ceiling, with a wheel to close them
        for (const [s, r, tone] of [[-0.35, 0.07, C.pipe], [-0.12, 0.05, C.accent], [0.12, 0.05, C.pipe]] as const) {
          rod(r, wall, s, wall / 2, 0.13, tone, true);
          for (const y of [0.35, 1.7, 2.6]) rod(r + 0.02, 0.05, s, y, 0.13, C.light, true);
        }
        add(room, new THREE.TorusGeometry(0.12, 0.016, 6, 18).translate(-0.12, 1.15, 0.27), C.red, at);
        box(0.22, 0.02, 0.02, -0.12, 1.15, 0.26, C.red);
        box(0.02, 0.22, 0.02, -0.12, 1.15, 0.26, C.red);
      }
    }
  }));

  // Overhead: beams across every room, and an air duct down its middle. And yellow and black on the floor at every door.
  const beam = (room: number, x: number, z: number, w: number, d: number) => {
    const at = new THREE.Matrix4().setPosition(x, 0, z);
    const flat = w > d;
    add(room, new THREE.BoxGeometry(w, 0.035, d + 0.1).translate(0, wall - 0.2, 0), C.steel, at);
    add(room, new THREE.BoxGeometry(flat ? w : w * 0.25, 0.2, flat ? d * 0.25 : d).translate(0, wall - 0.1, 0), C.steel, at);
  };
  for (let room = 0; room < 8; room++) {
    const cells = map.flatMap((row, z) => [...row].flatMap((_, x) => (open(x, z) && world.room(x, z) === room ? [{ x, z }] : [])));
    if (!cells.length) continue;
    const zs = [...new Set(cells.map((c) => c.z))];
    for (const z of zs) {
      if (z % 3 || (Math.abs(z - level.screen.z) < 3 && world.room(level.screen.x, level.screen.z) === room) || level.lamps.some((l) => l.z === z && world.room(l.x, l.z) === room)) continue;
      const xs = cells.filter((c) => c.z === z).map((c) => c.x);
      if (map[z].slice(Math.min(...xs), Math.max(...xs) + 1).includes("o")) continue; // not across the silo
      beam(room, ((Math.min(...xs) + Math.max(...xs) + 1) / 2) * CELL, mid(z), (Math.max(...xs) - Math.min(...xs) + 1) * CELL, 0.14);
    }
    const columns = [...new Set(cells.map((c) => c.x))].filter((x) => cells.filter((c) => c.x === x).length === zs.length && !level.lamps.some((l) => Math.abs(l.x - x) < 1 && world.room(l.x, l.z) === room));
    const x = columns[Math.floor(columns.length / 2)];
    if (x === undefined) continue;
    const [from, to] = [Math.min(...zs) * CELL, (Math.max(...zs) + 1) * CELL];
    const at = new THREE.Matrix4().setPosition(mid(x), wall - 0.42, (from + to) / 2);
    // Sheet by sheet, each a little lighter or darker than the last, and darker below, where less light gets.
    for (let z = from; z < to; z += 2) {
      const k = 0.84 + (((z * 7 + room * 5) % 9) / 9) * 0.3;
      const tone = (f: number) => new THREE.Color(C.pipe).multiplyScalar(k * f).getHex();
      const sheet = new THREE.BoxGeometry(0.62, 0.36, 2);
      sheet.setIndex([...sheet.index!.array].slice(0, 18)); // both sides and the top; no ends, because some of the replay's cameras hang inside
      add(room, sheet.translate(0, 0, z + 1 - (from + to) / 2), tone(1), at);
      add(room, new THREE.PlaneGeometry(0.62, 2).rotateX(Math.PI / 2).translate(0, -0.181, z + 1 - (from + to) / 2), tone(0.8), at);
    }
    for (let z = from + 1; z < to; z += 2) add(room, new THREE.BoxGeometry(0.7, 0.44, 0.05).translate(0, 0, z - (from + to) / 2), C.light, at);
    for (let z = from + 2; z < to - 1; z += 4) for (let k = 0; k < 5; k++) add(room, new THREE.BoxGeometry(0.4, 0.012, 0.035).translate(0, -0.185, z + k * 0.07 - (from + to) / 2), C.black, at);
  }
  map.forEach((row, z) => [...row].forEach((c, x) => {
    if (!/\d/.test(c)) return;
    for (const [dx, dz] of Object.values(STEP)) {
      if (!open(x + dx, z + dz)) continue;
      const at = new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(mid(x) + dx * (CELL / 2 + 0.16), 0.006, mid(z) + dz * (CELL / 2 + 0.16));
      for (let i = 0; i < 10; i++) add(world.room(x + dx, z + dz), new THREE.PlaneGeometry(0.2, 0.26).rotateX(-Math.PI / 2).translate(-0.9 + i * 0.2, 0, 0), i % 2 ? C.black : C.yellow, at);
    }
  }));

  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
  const made: { o: THREE.Object3D; cells: { x: number; z: number }[] }[] = []; // so that a room nobody sees isn't drawn
  rooms.forEach((parts, room) => {
    if (!parts.length) return;
    const m = new THREE.Mesh(mergeGeometries(parts), paint);
    m.receiveShadow = true;
    scene.add(m);
    made.push({ o: m, cells: map.flatMap((row, z) => [...row].flatMap((_, x) => (world.room(x, z) === room ? [{ x, z }] : []))) });
  });
  if (signs.length) scene.add(new THREE.Mesh(mergeGeometries(signs), new THREE.MeshStandardMaterial({ map: notices(), roughness: 0.7 })));
  if (lamps.length) scene.add(new THREE.Mesh(mergeGeometries(lamps), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.25, 1.2, 0.5) })));
  return made;
}
