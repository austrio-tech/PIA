// The launch base around the silo, seen only while the rocket flies: the pad with its lightning towers and fuel tanks, the
// assembly building, hangars, offices with lit windows, roads, lamps, trucks, a fence and trees. Metres; the silo's mouth is
// at 0, 0, 0. Everything that shares a material is one drawing call.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { glow, toTexture } from "./textures.ts";

export type Outside = { ground: HTMLImageElement; asphalt: HTMLImageElement; sheet: HTMLImageElement; groundNormal: THREE.Texture; sheetNormal: THREE.Texture };

/** The photographs for outside (public/game/look). null when one didn't arrive: painted surfaces only. */
export async function loadOutside(): Promise<Outside | null> {
  const [images, maps] = [new THREE.ImageLoader(), new THREE.TextureLoader()];
  const [i, m] = [(n: string) => images.loadAsync(`/game/look/${n}-color.webp`), (n: string) => maps.loadAsync(`/game/look/${n}-normal.webp`)];
  try {
    const [ground, asphalt, sheet, groundNormal, sheetNormal] = await Promise.all([i("ground"), i("asphalt"), i("sheet"), m("ground"), m("sheet")]);
    for (const t of [groundNormal, sheetNormal]) (t.wrapS = t.wrapT = THREE.RepeatWrapping), (t.anisotropy = 4);
    return { ground, asphalt, sheet, groundNormal, sheetNormal };
  } catch (e) {
    console.warn("[game] painted launch site only:", e);
    return null;
  }
}

const SIZE = 520; // the painted ground, edge to edge; beyond it the sky's own ground goes on (sky.ts)
const rand = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646; // the same base every time

type Kind = "facade" | "sheet" | "concrete" | "white" | "steel" | "dark" | "red" | "lit" | "cold" | "leaves";

export class Site {
  readonly root = new THREE.Group();
  private ground!: THREE.MeshStandardMaterial;
  private rest = new THREE.Group();
  private halos!: THREE.PointsMaterial;
  private beacons!: THREE.PointsMaterial;

  constructor(hole: { w: number; d: number }, photos: Outside | null) {
    const next = rand(77);
    const parts: Record<Kind, THREE.BufferGeometry[]> = { facade: [], sheet: [], concrete: [], white: [], steel: [], dark: [], red: [], lit: [], cold: [], leaves: [] };
    const [lamps, tops]: number[][] = [[], []];

    const put = (kind: Kind, g: THREE.BufferGeometry, x: number, y: number, z: number, turn = 0) => {
      const flat = g.index ? g.toNonIndexed() : g;
      if (turn) flat.rotateY(turn);
      parts[kind].push(flat.translate(x, y, z));
    };
    /** A box whose picture is `cell` metres wide and high on every side. */
    const box = (kind: Kind, w: number, h: number, d: number, x: number, y: number, z: number, turn = 0, cell = 0) => {
      const g = new THREE.BoxGeometry(w, h, d);
      if (cell) {
        const uv = g.attributes.uv;
        const long = [d, d, w, w, w, w];
        const high = [h, h, d, d, h, h];
        const shift = Math.floor(next() * 8) / 8;
        for (let i = 0; i < uv.count; i++) {
          const side = Math.floor(i / 4);
          const roof = side === 2 || side === 3;
          uv.setXY(i, roof && kind === "facade" ? 0.004 : Math.round(long[side] / cell) * uv.getX(i) / 8 + shift, roof && kind === "facade" ? 0.004 : Math.round(high[side] / cell) * uv.getY(i) / 8);
        }
      }
      put(kind, g, x, y + h / 2, z, turn);
    };
    const pole = (kind: Kind, r: number, h: number, x: number, y: number, z: number, sides = 8, top = r) => put(kind, new THREE.CylinderGeometry(top, r, h, sides), x, y + h / 2, z);
    const bar = (kind: Kind, r: number, a: THREE.Vector3, b: THREE.Vector3, sides = 5) => {
      const g = new THREE.CylinderGeometry(r, r, a.distanceTo(b), sides).toNonIndexed();
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
      put(kind, g, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    };
    const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
    const lamp = (x: number, z: number, dx = 0, dz = 0) => {
      pole("dark", 0.11, 7.5, x, 0, z, 6, 0.07);
      if (dx || dz) bar("dark", 0.05, V(x, 7.4, z), V(x + dx * 1.7, 7.7, z + dz * 1.7));
      box("lit", dx ? 1 : 0.4, 0.12, dx ? 0.4 : 1, x + dx * 1.7, 7.55, z + dz * 1.7);
      lamps.push(x + dx * 1.7, 7.4, z + dz * 1.7);
    };

    // ---- the pad: the silo's mouth, its rails and doors, lightning towers, water and fuel
    const [hw, hd] = [hole.w / 2, hole.d / 2];
    for (const s of [-1, 1]) {
      box("concrete", hole.w + 2.4, 0.55, 1.1, 0, 0, s * (hd + 0.6));
      box("concrete", 1.1, 0.55, hole.d + 1.1, s * (hw + 0.6), 0, 0);
      box("red", hole.w + 2.4, 0.06, 0.16, 0, 1.35, s * (hd + 1));
      box("steel", hw, 0.7, hole.d + 1.6, s * (hw * 1.5 + 3.4), 0.05, 0); // the silo's two lids, slid aside
      for (let i = 0; i < 4; i++) box("dark", 0.25, 0.3, hole.d + 1.6, s * (hw + 4.4 + i * 1.35), 0.75, 0);
      box("dark", hole.w * 3 + 8, 0.12, 0.3, 0, 0, s * (hd + 1.6));
      for (let i = -4; i <= 4; i++) pole("red", 0.04, 1, (i * hole.w) / 8, 0.4, s * (hd + 1), 6);
    }
    for (const [x, z] of [[-27, -25], [27, -25], [27, 25], [-27, 27]]) {
      const tall = 52;
      const wide = (y: number) => 2 - (1.4 * y) / tall;
      for (let i = 0; i < 13; i++) {
        const [a, b] = [(i * tall) / 13, ((i + 1) * tall) / 13];
        const at = (n: number, y: number) => V(x + (n === 1 || n === 2 ? 1 : -1) * wide(y), y, z + (n > 1 ? 1 : -1) * wide(y));
        for (let n = 0; n < 4; n++) {
          bar(i % 4 < 2 ? "red" : "white", 0.12, at(n, a), at(n, b), 4);
          bar("steel", 0.05, at(n, a), at((n + 1) % 4, b), 3);
          bar("steel", 0.05, at(n, b), at((n + 1) % 4, b), 3);
        }
      }
      pole("steel", 0.07, 9, x, tall, z, 5, 0.02);
      tops.push(x, tall + 0.4, z);
      box("concrete", 6, 0.6, 6, x, 0, z);
    }
    for (let i = 0; i < 3; i++) {
      const [x, z] = [52 + i * 15, -36];
      put("white", new THREE.SphereGeometry(5.2, 28, 18), x, 8, z);
      put("steel", new THREE.TorusGeometry(5.24, 0.12, 6, 36).rotateX(Math.PI / 2), x, 8, z);
      for (let n = 0; n < 8; n++) bar("steel", 0.18, V(x + Math.cos((n * Math.PI) / 4) * 5.1, 8, z + Math.sin((n * Math.PI) / 4) * 5.1), V(x + Math.cos((n * Math.PI) / 4) * 5.4, 0, z + Math.sin((n * Math.PI) / 4) * 5.4));
      bar("steel", 0.25, V(x, 2.6, z), V(x, 0.8, z + 9), 8);
      tops.push(x, 13.6, z);
    }
    for (const y of [0.8, 1.4]) {
      bar("steel", 0.24, V(84, y, -27), V(12, y, -27 + y), 8);
      bar("steel", 0.24, V(12, y, -27 + y), V(12, y, -hd - 3), 8);
    }
    for (let i = 0; i < 12; i++) box("dark", 0.3, 1.6, 1.4, 14 + i * 6, 0, -26.4);
    for (let i = 0; i < 4; i++) {
      put("white", new THREE.CapsuleGeometry(1.9, 10, 8, 20).rotateX(Math.PI / 2), 50 + i * 6, 3, -56);
      for (const z of [-60, -52]) box("concrete", 3, 1.3, 0.7, 50 + i * 6, 0, z);
    }
    pole("white", 1.5, 26, 34, 0, -48, 20, 1.1); // the water that keeps the pad cool
    put("white", new THREE.SphereGeometry(6, 28, 18).scale(1, 0.72, 1), 34, 29, -48);
    tops.push(34, 34, -48);

    // ---- the assembly building, where rockets are put together
    const [ax, az] = [118, -112];
    box("white", 58, 66, 48, ax, 0, az);
    for (const s of [-1, 0, 1]) {
      box("dark", 11, 58, 0.5, ax + s * 17, 0, az + 24.2);
      for (let n = 1; n < 9; n++) box("steel", 11, 0.35, 0.3, ax + s * 17, n * 6.4, az + 24.6);
      box("lit", 9.4, 0.5, 0.2, ax + s * 17, 58.6, az + 24.6);
    }
    box("lit", 9.4, 5.4, 0.2, ax, 0.2, az + 24.8);
    for (const s of [-1, 1]) {
      box("red", 2.2, 66.2, 0.6, ax + s * 27.4, 0, az + 24);
      box("sheet", 16, 24, 40, ax + s * 37, 0, az, 0, 4);
    }
    box("concrete", 60, 1.6, 50, ax, 66, az);
    for (let i = 0; i < 7; i++) box(i % 2 ? "steel" : "concrete", 5, 2.6, 5, ax - 22 + i * 7, 67.6, az + (i % 3) * 9 - 10);
    for (const [x, z] of [[-28, -23], [28, -23], [28, 23], [-28, 23]]) tops.push(ax + x, 69.4, az + z);
    this.sign("PIA", 21, 10.5, ax, 61.7, az + 24.95, 0);

    // ---- hangars: a round roof of metal sheets, light under the door
    for (const [x, z, w, d, turn] of [[62, 62, 26, 40, 0], [94, 62, 26, 40, 0], [126, 62, 26, 40, 0], [-86, -74, 24, 36, Math.PI / 2], [-86, -104, 24, 36, Math.PI / 2]] as const) {
      const roof = new THREE.CylinderGeometry(w / 2, w / 2, d, 28, 1, false, -Math.PI / 2, Math.PI).rotateX(-Math.PI / 2).scale(1, 0.75, 1);
      const uv = roof.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * (d / 32), uv.getX(i));
      put("sheet", roof, x, 2, z, turn);
      const [s, c] = [Math.sin(turn), Math.cos(turn)];
      const local = (kind: Kind, bw: number, bh: number, bd: number, lx: number, y: number, lz: number) => box(kind, bw, bh, bd, x + lx * c + lz * s, y, z - lx * s + lz * c, turn);
      local("concrete", w + 0.6, 2, d, 0, 0, 0);
      for (const e of [-1, 1]) {
        local("dark", w * 0.62, 7.4, 0.3, 0, 0, e * (d / 2 + 0.1));
        for (let n = -2; n <= 2; n++) local("steel", 0.22, 7.4, 0.2, n * w * 0.124, 0, e * (d / 2 + 0.3));
        local("lit", w * 0.6, 0.28, 0.2, 0, 7.5, e * (d / 2 + 0.3));
        const [lx, lz] = [x + (d / 2 + 1.5) * e * s, z + (d / 2 + 1.5) * e * c];
        lamps.push(lx, 7.4, lz);
      }
    }

    // ---- offices, crew quarters, launch control: windows, roofs full of machines
    const office = (x: number, z: number, w: number, h: number, d: number) => {
      box("facade", w, h, d, x, 0, z, 0, 3);
      for (const [bw, bd, bx, bz] of [[w + 0.5, 0.4, 0, d / 2], [w + 0.5, 0.4, 0, -d / 2], [0.4, d, w / 2, 0], [0.4, d, -w / 2, 0]]) box("concrete", bw, 0.9, bd, x + bx, h, z + bz);
      box("concrete", w - 0.4, 0.2, d - 0.4, x, h, z);
      for (let i = 0; i < Math.max(2, (w * d) / 70); i++) {
        const [px, pz] = [(next() - 0.5) * (w - 5), (next() - 0.5) * (d - 5)];
        if (next() < 0.6) {
          box("steel", 2.2, 1.3, 1.6, x + px, h + 0.2, z + pz);
          put("dark", new THREE.CylinderGeometry(0.5, 0.5, 0.12, 12), x + px, h + 1.56, z + pz);
        } else pole("steel", 0.3, 1.8, x + px, h + 0.2, z + pz, 8);
      }
      box("lit", 2.6, 0.18, 1.2, x, 3, z + d / 2 + 0.6);
      box("dark", 3, 0.12, 1.8, x, 3.2, z + d / 2 + 0.8);
      lamps.push(x, 2.8, z + d / 2 + 1);
    };
    for (const [x, z, w, h, d] of [[-52, -44, 30, 12, 15], [-94, -42, 24, 18, 15], [-54, -76, 18, 9, 24], [-124, -48, 21, 12, 18], [58, 26, 24, 9, 12], [96, 24, 27, 15, 15], [132, 22, 18, 21, 15],
      [-132, 76, 27, 12, 15], [-94, 104, 21, 9, 18], [-60, 118, 30, 15, 12], [28, 88, 18, 9, 15], [28, 124, 24, 12, 15], [70, 124, 27, 12, 15], [116, 126, 21, 18, 15], [160, 110, 24, 9, 18], [166, -28, 21, 12, 21], [-166, -20, 24, 9, 15], [-164, -88, 27, 15, 18]]) office(x, z, w, h, d);
    // Launch control's roof: dishes that listen to the rocket.
    for (const [x, y, z, r, a] of [[-60, 12.4, -46, 3.4, 0.6], [-46, 12.4, -42, 2.2, 0.9], [-104, 0, 40, 9, 0.7]]) {
      pole("concrete", r * 0.35, r * 0.9, x, y, z, 14, r * 0.22);
      const dish = new THREE.SphereGeometry(r, 28, 10, 0, Math.PI * 2, 0, 0.95).rotateX(Math.PI).translate(0, r * 0.95, 0);
      const back = new THREE.SphereGeometry(r * 1.01, 28, 10, 0, Math.PI * 2, 0, 0.95).rotateX(Math.PI).translate(0, r * 0.95, 0);
      const tip = new THREE.CylinderGeometry(r * 0.02, r * 0.02, r * 0.8, 5).translate(0, r * 0.35, 0);
      const middle = [x, y + r * 0.95, z] as const;
      for (const [g, kind] of [[dish, "white"], [back, "steel"], [tip, "steel"]] as const) put(kind, g.rotateZ(-a), ...middle, 0.5);
      tops.push(x, y + r * 1.9, z);
    }

    // ---- lamps along the roads, trucks, the fence, trees
    for (let i = 2; i < 11; i++) {
      const m = i * 21;
      for (const s of [-1, 1]) {
        lamp(s * m, 5.6, 0, -1);
        lamp(5.6, s * m, -1, 0);
      }
    }
    for (const x of [-23, -9, 9, 23]) for (const z of [-21, 21]) lamp(x, z);
    const truck = (x: number, z: number, turn: number, kind: Kind) => {
      const [s, c] = [Math.sin(turn), Math.cos(turn)];
      const b = (k: Kind, w: number, h: number, d: number, lx: number, y: number, lz: number) => box(k, w, h, d, x + lx * c + lz * s, y, z - lx * s + lz * c, turn);
      b(kind, 2.4, 2.3, 5, 0, 1, -1.2);
      b("dark", 2.2, 0.5, 7.4, 0, 0.6, 0);
      b(kind, 2.3, 1.7, 1.9, 0, 0.9, 2.6);
      b("dark", 2.05, 0.7, 0.1, 0, 1.8, 3.56);
      for (const e of [-1, 1]) {
        b("cold", 0.34, 0.22, 0.08, e * 0.8, 1.1, 3.58);
        for (const lz of [-2.8, -1.4, 2.5]) put("dark", new THREE.CylinderGeometry(0.52, 0.52, 0.34, 14).rotateZ(Math.PI / 2), x + e * 1.05 * c + lz * s, 0.52, z - e * 1.05 * s + lz * c, turn);
      }
      lamps.push(x + 3.8 * s, 1.1, z + 3.8 * c);
    };
    for (const [x, z, t] of [[40, 3, -1.5], [48, 3, -1.5], [56, 3, -1.5], [-3, 44, 3.1], [-3, 54, 3.1], [78, 40, 0.4], [84, 41, 0.3], [-70, -58, 1.6], [-70, -53, 1.6], [104, -76, 0], [112, -76, 0.1], [-112, 62, 2.2]] as const) truck(x, z, t, next() < 0.5 ? "leaves" : "concrete");
    const far = 226;
    for (let i = -28; i <= 28; i++)
      for (const [x, z] of [[i * 8, -far], [i * 8, far], [-far, i * 8], [far, i * 8]]) pole("dark", 0.07, 3, x, 0, z, 4);
    for (const y of [0.5, 1.5, 2.5, 3]) for (const s of [-1, 1]) {
      box("dark", far * 2, 0.04, 0.04, 0, y, s * far);
      box("dark", 0.04, 0.04, far * 2, s * far, y, 0);
    }
    for (let i = 0, n = 0; n < 190 && i < 2000; i++) {
      const [x, z] = [(next() - 0.5) * 500, (next() - 0.5) * 500];
      if (Math.min(Math.abs(x), Math.abs(z)) < 13 || Math.hypot(x, z) < 72 || (x > 40 && x < 175 && z < -60) || (Math.abs(z - 62) < 26 && x > 40 && x < 146) || (x < 0 && x > -80 && z > 0 && z < 40)) continue;
      if (Math.hypot(x, z) < 200 && next() < 0.72) continue; // few between the buildings, many outside
      const h = 2.6 + next() * 4.2;
      pole("dark", 0.17, h * 0.55, x, 0, z, 5, 0.1);
      for (let k = 0; k < 4; k++) {
        const g = new THREE.IcosahedronGeometry(h * (0.2 + next() * 0.12), 1);
        const p = g.attributes.position;
        for (let v = 0; v < p.count; v++) {
          const j = 1 + 0.28 * Math.sin(p.getX(v) * 9 + p.getY(v) * 7 + p.getZ(v) * 11 + k);
          p.setXYZ(v, p.getX(v) * j, p.getY(v) * j * 0.8, p.getZ(v) * j);
        }
        g.computeVertexNormals();
        put("leaves", g, x + (next() - 0.5) * h * 0.3, h * (0.55 + next() * 0.3), z + (next() - 0.5) * h * 0.3);
      }
      n++;
    }

    // ---- what it is all made of
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, fog: false, ...o });
    const [wall, light] = this.windows();
    const sheet = photos && toTexture(this.copy(photos.sheet, 512));
    const mats: Record<Kind, THREE.Material> = {
      facade: std({ map: wall, emissiveMap: light, emissive: 0xffffff, emissiveIntensity: 1.7 }),
      sheet: std({ color: 0x8b98a3, map: sheet, normalMap: photos?.sheetNormal ?? null, roughness: 0.55, metalness: 0.35 }),
      concrete: std({ color: 0x6f7478 }), white: std({ color: 0xb4bac0, roughness: 0.5, side: THREE.DoubleSide }), steel: std({ color: 0x7c868f, roughness: 0.45, metalness: 0.6 }),
      dark: std({ color: 0x24292f, roughness: 0.6 }), red: std({ color: 0xb83a22, roughness: 0.6 }), leaves: std({ color: 0x2c3a22 }),
      lit: new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 2.2, 1.25), fog: false }), cold: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.8, 3.2), fog: false }),
    };
    for (const kind of Object.keys(parts) as Kind[]) this.rest.add(new THREE.Mesh(mergeGeometries(parts[kind]), mats[kind]));
    const points = (at: number[], color: THREE.Color, size: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
      const m = new THREE.PointsMaterial({ map: glow(), color, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      this.rest.add(new THREE.Points(g, m));
      return m;
    };
    this.halos = points(lamps, new THREE.Color(1.1, 0.78, 0.42), 7);
    this.beacons = points(tops, new THREE.Color(3, 0.25, 0.2), 6);
    this.root.add(this.rest);
    this.floor(hole, photos, lamps);
  }

  private copy(image: HTMLImageElement, size: number) {
    const c = document.createElement("canvas");
    c.width = c.height = size;
    c.getContext("2d")!.drawImage(image, 0, 0, size, size);
    return c;
  }

  private sign(text: string, w: number, h: number, x: number, y: number, z: number, turn: number) {
    const c = document.createElement("canvas");
    [c.width, c.height] = [512, 256];
    const g = c.getContext("2d")!;
    g.fillStyle = "#e8edf2";
    g.font = "900 220px Arial, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(text, 256, 138);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: toTexture(c), transparent: true, color: new THREE.Color(1.5, 1.5, 1.6), fog: false }));
    m.position.set(x, y, z);
    m.rotation.y = turn;
    this.rest.add(m);
  }

  /** Eight windows by eight, 3 metres each: the wall by day, and what shines at night. */
  private windows() {
    const next = rand(5);
    const [a, b] = [0, 1].map(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 1024;
      return c;
    });
    const [w, l] = [a.getContext("2d")!, b.getContext("2d")!];
    w.fillStyle = "#6b7075";
    w.fillRect(0, 0, 1024, 1024);
    l.fillStyle = "#000";
    l.fillRect(0, 0, 1024, 1024);
    for (let i = 0; i < 9000; i++) {
      w.fillStyle = `rgba(${next() > 0.5 ? "255,255,255" : "0,0,0"},${next() * 0.05})`;
      w.fillRect(next() * 1024, next() * 1024, 3, 1 + next() * 14);
    }
    for (let y = 0; y < 8; y++) {
      w.fillStyle = "#4e5358";
      w.fillRect(0, y * 128 + 120, 1024, 8);
      for (let x = 0; x < 8; x++) {
        const [px, py] = [x * 128 + 22, y * 128 + 26];
        w.fillStyle = "#30353a";
        w.fillRect(px - 5, py - 5, 94, 80);
        const g = w.createLinearGradient(px, py, px + 84, py + 70);
        g.addColorStop(0, "#1b2836");
        g.addColorStop(1, "#0c1218");
        w.fillStyle = g;
        w.fillRect(px, py, 84, 70);
        w.fillStyle = "rgba(0,0,0,.25)";
        w.fillRect(px - 2, py + 76, 90, 14);
        if (next() < 0.36) {
          const warm = next() < 0.75;
          const s = l.createLinearGradient(0, py, 0, py + 70);
          const k = 0.55 + next() * 0.45;
          const tone = warm ? [255, 196, 112] : [170, 210, 240];
          s.addColorStop(0, `rgb(${tone.map((t) => Math.round(t * k)).join()})`);
          s.addColorStop(1, `rgb(${tone.map((t) => Math.round(t * k * 0.45)).join()})`);
          l.fillStyle = s;
          l.fillRect(px, py, 84, 70);
          l.fillStyle = "rgba(0,0,0,.75)";
          if (next() < 0.5) l.fillRect(px, py, 84, 12 + next() * 34); // a blind
          if (next() < 0.4) l.fillRect(px + next() * 60, py + 42, 22, 28);
        }
        for (const c of [w, l]) {
          c.fillStyle = c === w ? "#30353a" : "#000";
          c.fillRect(px + 40, py, 4, 70);
        }
      }
    }
    return [toTexture(a), toTexture(b)];
  }

  /** The ground: earth, asphalt roads with their markings, the concrete pad, tyre tracks, and the light under every lamp. */
  private floor(hole: { w: number; d: number }, photos: Outside | null, lamps: number[]) {
    const next = rand(9);
    const px = 2048;
    const c = document.createElement("canvas");
    c.width = c.height = px;
    const g = c.getContext("2d")!;
    const k = px / SIZE;
    const at = (m: number) => px / 2 + m * k;
    const rect = (x: number, z: number, w: number, d: number) => g.fillRect(at(x - w / 2), at(z - d / 2), w * k, d * k);
    const tiled = (image: HTMLImageElement | undefined, metres: number, back: string) => {
      if (!image) return back;
      const p = g.createPattern(this.copy(image, Math.round(metres * k)), "repeat")!;
      return p;
    };
    g.fillStyle = tiled(photos?.ground, 70, "#4a3f30");
    g.fillRect(0, 0, px, px);
    g.fillStyle = "rgba(20,22,16,.5)";
    g.fillRect(0, 0, px, px);
    for (let i = 0; i < 900; i++) { // dry grass and darker earth
      const [x, z, r] = [next() * px, next() * px, 6 + next() * 46];
      const s = g.createRadialGradient(x, z, 0, x, z, r);
      s.addColorStop(0, next() > 0.45 ? "rgba(46,54,28,.35)" : "rgba(14,12,9,.3)");
      s.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = s;
      g.fillRect(x - r, z - r, r * 2, r * 2);
    }
    const road = tiled(photos?.asphalt, 12, "#34373a");
    const street = (x: number, z: number, w: number, d: number) => {
      g.fillStyle = "rgba(15,14,12,.55)";
      rect(x, z, w + 1.6, d + 1.6);
      g.fillStyle = road;
      rect(x, z, w, d);
    };
    street(0, 0, SIZE, 8.5);
    street(0, 0, 8.5, SIZE);
    for (const [x, z, w, d] of [[118, -46, 9, 84], [94, 86, 110, 7], [94, 38, 110, 7], [-100, -60, 7, 112], [-76, -88, 48, 7], [-76, -60, 48, 7], [-70, 66, 7, 124], [-100, 88, 66, 7], [28, 66, 7, 132], [150, 0, 7, 130], [-150, -40, 7, 90], [72, 108, 150, 6]]) street(x, z, w, d);
    street(118, -80, 74, 20); // the yard in front of the assembly building
    street(94, 90, 108, 14);
    g.fillStyle = "#666a6c"; // the pad, cast in slabs
    rect(0, 0, 62, 60);
    rect(68, -44, 54, 40);
    for (let x = -31; x < 31; x += 6.2) for (let z = -30; z < 30; z += 6) {
      g.fillStyle = `rgba(${next() > 0.5 ? "255,255,255" : "0,0,0"},${next() * 0.1})`;
      rect(x + 3.1, z + 3, 6, 5.8);
    }
    g.strokeStyle = "rgba(20,22,24,.8)";
    g.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      for (const [a, b, p, q] of [[-31 + i * 6.2, -30, -31 + i * 6.2, 30], [-31, -30 + i * 6, 31, -30 + i * 6]]) {
        g.beginPath();
        g.moveTo(at(a), at(b));
        g.lineTo(at(p), at(q));
        g.stroke();
      }
    }
    const burnt = g.createRadialGradient(px / 2, px / 2, 4 * k, px / 2, px / 2, 24 * k); // other launches
    burnt.addColorStop(0, "rgba(8,7,6,.85)");
    burnt.addColorStop(1, "rgba(8,7,6,0)");
    g.fillStyle = burnt;
    rect(0, 0, 50, 50);
    g.fillStyle = "#c99a2e"; // yellow lines
    for (let a = 34; a < SIZE / 2; a += 7) for (const s of [-1, 1]) {
      rect(s * a, 0, 3.4, 0.28);
      rect(0, s * a, 0.28, 3.4);
    }
    g.strokeStyle = "#c99a2e";
    g.lineWidth = 0.7 * k;
    g.strokeRect(at(-hole.w / 2 - 4), at(-hole.d / 2 - 4), (hole.w + 8) * k, (hole.d + 8) * k);
    g.strokeRect(at(-29.5), at(-28.5), 59 * k, 57 * k);
    g.strokeStyle = "#c8cdd2";
    g.beginPath();
    g.arc(at(96), at(-10), 11 * k, 0, 7); // for helicopters
    g.stroke();
    g.fillStyle = "#c8cdd2";
    for (const [x, w, d] of [[92.5, 1.6, 10], [99.5, 1.6, 10], [96, 7, 1.6]]) rect(x, -10, w, d);
    g.strokeStyle = "rgba(10,9,8,.28)";
    g.lineWidth = 1.2;
    for (let i = 0; i < 26; i++) { // tyre tracks
      const [x, z, a] = [(next() - 0.5) * 380, (next() - 0.5) * 380, next() * 6.3];
      for (const o of [0, 2]) {
        g.beginPath();
        g.arc(at(x), at(z), (18 + o) * k, a, a + 0.5 + next());
        g.stroke();
      }
    }
    // Painted light: a real one for every lamp would be far too many.
    const shine = document.createElement("canvas");
    shine.width = shine.height = px / 2;
    const s = shine.getContext("2d")!;
    s.fillStyle = "#000";
    s.fillRect(0, 0, px / 2, px / 2);
    s.globalCompositeOperation = "lighter";
    for (let i = 0; i < lamps.length; i += 3) {
      const [x, z, r] = [at(lamps[i]) / 2, at(lamps[i + 2]) / 2, (lamps[i + 1] > 5 ? 15 : 9) * (k / 2)];
      const h = s.createRadialGradient(x, z, 0, x, z, r);
      h.addColorStop(0, "rgba(255,196,120,.6)");
      h.addColorStop(0.35, "rgba(255,186,104,.24)");
      h.addColorStop(1, "rgba(0,0,0,0)");
      s.fillStyle = h;
      s.fillRect(x - r, z - r, r * 2, r * 2);
    }
    // It ends softly: from there on the sky's own ground takes over.
    g.globalCompositeOperation = "destination-in";
    const edge = g.createRadialGradient(px / 2, px / 2, px * 0.36, px / 2, px / 2, px * 0.5);
    edge.addColorStop(0, "#fff");
    edge.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = edge;
    g.fillRect(0, 0, px, px);

    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const glowing = new THREE.CanvasTexture(shine);
    glowing.colorSpace = THREE.SRGBColorSpace;
    const half = SIZE / 2;
    const plate = new THREE.Shape([[-half, -half], [half, -half], [half, half], [-half, half]].map(([a, b]) => new THREE.Vector2(a, b)));
    plate.holes.push(new THREE.Path([[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => new THREE.Vector2((a * hole.w) / 2, (b * hole.d) / 2))));
    const flat = new THREE.ShapeGeometry(plate);
    const uv = flat.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / SIZE + 0.5, uv.getY(i) / SIZE + 0.5);
    const normal = photos?.groundNormal ?? null;
    normal?.repeat.set(SIZE / 9, SIZE / 9);
    this.ground = new THREE.MeshStandardMaterial({ map, normalMap: normal, emissive: 0xffffff, emissiveMap: glowing, emissiveIntensity: 0.32, roughness: 0.95, fog: false, transparent: true });
    const ground = new THREE.Mesh(flat, this.ground);
    ground.rotation.x = -Math.PI / 2;
    ground.renderOrder = -0.5;
    this.root.add(ground);
  }

  /** up: how high the eyes are. From far away the small things melt into the ground, which by then has its own light there. */
  step(up: number, clock: number) {
    this.rest.visible = up < 7000;
    this.root.visible = up < 12000;
    this.ground.opacity = Math.max(0, Math.min(1, (12000 - up) / 6000));
    this.halos.size = 7 + up * 0.004;
    this.beacons.opacity = clock % 1.6 < 0.8 ? 1 : 0.12;
  }
}
