// The wrist unit: the agent's left forearm, seen through their own eyes, with a phone-sized screen strapped to it, and
// the right hand that taps it. Everything is modelled here, in centimetres: the hands are one smooth surface around a set
// of bones, the sleeves are rings along the arm. Hang `root` on the camera; the camera has to be in the scene.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

type P3 = [number, number, number];
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (k: number, lo = 0, hi = 1) => ((k = clamp((k - lo) / (hi - lo))), k * k * k * (k * (k * 6 - 15) + 10));
const rgb = (hex: number) => new THREE.Color(hex);

const CLOTH = rgb(0x2b3440); // the sleeves
const CUFF = rgb(0x1d242d);
const GLOVE = rgb(0x24272b);
const PANEL = rgb(0x3a3e43); // lighter leather on the back of the glove
const STITCH = rgb(0x8d8468);
const RUBBER = rgb(0x171b20);
const GUARD = rgb(0x30353b);
const CASE = rgb(0x2a3036);
const METAL = rgb(0x7d858c);
const AMBER = rgb(0xc98a1c);

/** The screen on the arm, in centimetres, and its picture in pixels. */
const SCREEN = { w: 8.9, h: 12.9, px: 560, py: 812 };

/** Points, colours and triangles on their way into one geometry. */
class Shape {
  private at: number[] = [];
  private out: number[] = [];
  private ink: number[] = [];
  private map: number[] = [];
  private tri: number[] = [];

  point(p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, shade: number, u: number, v: number) {
    this.at.push(p.x, p.y, p.z);
    this.out.push(n.x, n.y, n.z);
    this.ink.push(c.r * shade, c.g * shade, c.b * shade);
    this.map.push(u, v);
    return this.at.length / 3 - 1;
  }

  face(a: number, b: number, c: number) {
    this.tri.push(a, b, c);
  }

  /** A skin over a grid of points: u runs along the arm, a around it. Seen from outside, a goes to the right. */
  skin(us: number[], as: number[], where: (u: number, a: number) => THREE.Vector3, color: (u: number, a: number, p: THREE.Vector3) => [THREE.Color, number], grain = 0.42) {
    const rows = us.map((u) => as.map((a) => {
      const p = where(u, a);
      const side = where(u, a + 0.02).sub(where(u, a - 0.02));
      const along = where(u + 0.02, a).sub(where(u - 0.02, a));
      const [c, shade] = color(u, a, p);
      return this.point(p, side.cross(along).normalize(), c, shade, a * 5.4 * grain, u * grain);
    }));
    for (let i = 0; i + 1 < rows.length; i++) {
      for (let j = 0; j + 1 < as.length; j++) {
        const [a, b, c, d] = [rows[i][j], rows[i][j + 1], rows[i + 1][j + 1], rows[i + 1][j]];
        this.face(a, b, c);
        this.face(a, c, d);
      }
    }
  }

  /** A ready-made geometry, in one colour and without a weave. */
  add(g: THREE.BufferGeometry, c: THREE.Color, m: THREE.Matrix4, shade: (p: THREE.Vector3) => number = () => 1) {
    const [at, out] = [g.getAttribute("position"), g.getAttribute("normal")];
    const turn = new THREE.Matrix3().getNormalMatrix(m);
    const from = this.at.length / 3;
    for (let i = 0; i < at.count; i++) {
      const p = new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(m);
      this.point(p, new THREE.Vector3().fromBufferAttribute(out, i).applyMatrix3(turn).normalize(), c, shade(p), 0, 0);
    }
    const corner = (i: number) => from + (g.index ? g.index.getX(i) : i);
    const mirrored = m.determinant() < 0;
    for (let i = 0; i < (g.index?.count ?? at.count); i += 3) this.tri.push(corner(i), corner(mirrored ? i + 2 : i + 1), corner(mirrored ? i + 1 : i + 2));
    g.dispose();
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.out, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.ink, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.map, 2));
    g.setIndex(this.tri);
    return g;
  }
}

const range = (from: number, to: number, n: number) => Array.from({ length: n + 1 }, (_, i) => mix(from, to, i / n));

/* ---------- hands ---------- */

type Bone = { a: THREE.Vector3; b: THREE.Vector3; ra: number; rb: number };
type Finger = { knuckle: P3; long: [number, number, number]; r: number; bend: [number, number, number]; splay: number };
type Hand = { fingers: Finger[]; thumb: P3[] };

/** Bones that belong together, as plain numbers: measuring is most of the work, and it is done some 100,000 times. */
class Limb {
  private n: Float64Array;
  private mid: THREE.Vector3;
  private reach = 0;

  constructor(bones: Bone[]) {
    this.n = new Float64Array(bones.flatMap(({ a, b, ra, rb }) => [a.x, a.y, a.z, b.x - a.x, b.y - a.y, b.z - a.z, 1 / a.distanceToSquared(b), ra, rb - ra]));
    this.mid = new THREE.Box3().setFromPoints(bones.flatMap((b) => [b.a, b.b])).getCenter(V(0, 0, 0));
    for (const { a, b, ra, rb } of bones) this.reach = Math.max(this.reach, a.distanceTo(this.mid) + ra, b.distanceTo(this.mid) + rb);
  }

  /** How far this limb is at least. */
  least(x: number, y: number, z: number) {
    const [dx, dy, dz] = [x - this.mid.x, y - this.mid.y, z - this.mid.z];
    return Math.sqrt(dx * dx + dy * dy + dz * dz) - this.reach;
  }

  /** The distance to its skin; the bones flow into each other over a width of k. */
  far(x: number, y: number, z: number, k: number) {
    const n = this.n;
    let d = 99;
    for (let i = 0; i < n.length; i += 9) {
      const px = x - n[i], py = y - n[i + 1], pz = z - n[i + 2];
      let t = (px * n[i + 3] + py * n[i + 4] + pz * n[i + 5]) * n[i + 6];
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = px - n[i + 3] * t, dy = py - n[i + 4] * t, dz = pz - n[i + 5] * t;
      d = melt(d, Math.sqrt(dx * dx + dy * dy + dz * dz) - n[i + 7] - n[i + 8] * t, k);
    }
    return d;
  }
}
/** Two shapes flowing into each other over a width of k. */
const melt = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

const lean = (finger: Finger, bend: number) => V(finger.splay, Math.cos(bend), -Math.sin(bend)).normalize();

/** A gloved hand: the wrist at the origin, fingers along +y, its back to +z, the thumb on the +x side (a left hand). */
function hand({ fingers, thumb }: Hand, out: Shape, m: THREE.Matrix4, mirror: boolean, S: number) {
  const palm: Bone[] = [
    { a: V(0.95, -2.6, -0.1), b: V(1, 1.2, 0), ra: 2.05, rb: 1.9 },
    { a: V(-0.95, -2.6, -0.1), b: V(-1, 1.2, 0), ra: 2.05, rb: 1.85 },
  ];
  const digits = fingers.map((f) => {
    const k = V(...f.knuckle);
    palm.push({ a: V(k.x * 0.52, 0.6, -0.1), b: k.clone(), ra: 1.75, rb: f.r * 1.2 });
    let from = k;
    return f.long.map((long, i): Bone => {
      const to = from.clone().addScaledVector(lean(f, f.bend[i]), long);
      const bone = { a: from, b: to, ra: f.r * [1.12, 1.03, 0.95][i], rb: f.r * [1.0, 0.93, 0.8][i] };
      from = to;
      return bone;
    });
  });
  const t = thumb.map((p) => V(...p));
  const thumbs: Bone[] = [{ a: t[0], b: t[1], ra: 1.75, rb: 1.36 }, { a: t[1], b: t[2], ra: 1.3, rb: 1.12 }, { a: t[2], b: t[3], ra: 1.13, rb: 0.86 }];

  const [back, thumbLimb, ...rest] = [palm, thumbs, ...digits].map((b) => new Limb(b));
  const far = (x: number, y: number, z: number) => {
    let d = back.far(x, y, z, 1.1);
    let f = 99;
    for (const one of rest) if (one.least(x, y, z) < Math.min(d, f) + 0.6) f = melt(f, one.far(x, y, z, 0.22), 0.12);
    d = melt(d, f, 0.55);
    if (thumbLimb.least(x, y, z) < d + 0.7) d = melt(d, thumbLimb.far(x, y, z, 0.3), 0.7);
    // Leather gathers a little where the wrist bends.
    return y > 3 ? d : d + 0.07 * Math.sin(y * 4.6 + x * 0.9) * Math.exp(-((y + 0.2) ** 2) / 1.6);
  };
  const normal = ({ x, y, z }: THREE.Vector3, e = 0.05) => { // four looks, from the corners of a tiny pyramid
    const [a, b, c, d] = [far(x + e, y - e, z - e), far(x - e, y - e, z + e), far(x - e, y + e, z - e), far(x + e, y + e, z + e)];
    return V(a - b - c + d, -a - b + c + d, -a + b - c + d).normalize();
  };

  // The surface, in cells S wide: one point in every cell the skin passes through, pulled onto it, and joined with its neighbours.
  const all = [...palm, ...digits.flat(), ...thumbs];
  const box = new THREE.Box3().setFromPoints(all.flatMap((b) => [b.a, b.b])).expandByScalar(2.3);
  box.min.y = -2.4; // the rest is inside the sleeve
  const [nx, ny, nz] = [box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z].map((d) => Math.ceil(d / S) + 1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);
  const B = 4; // blocks far from the skin are measured once, not in every corner
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const d = far(box.min.x + (i + 1.5) * S, box.min.y + (j + 1.5) * S, box.min.z + (k + 1.5) * S);
    const skip = Math.abs(d) > S * 3.2;
    for (let c = k; c < Math.min(nz, k + B); c++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) {
      field[at(a, b, c)] = skip ? d : far(box.min.x + a * S, box.min.y + b * S, box.min.z + c * S);
    }
  }
  const cells = new Map<number, { id: number; n: THREE.Vector3 }>();
  const flip = m.clone().multiply(new THREE.Matrix4().makeScale(mirror ? -1 : 1, 1, 1));
  const turn = new THREE.Matrix3().getNormalMatrix(flip);
  const cell = (i: number, j: number, k: number) => {
    const key = at(i, j, k);
    const known = cells.get(key);
    if (known) return known;
    const p = V(0, 0, 0);
    let n = 0;
    for (let e = 0; e < 12; e++) { // the cell's twelve edges
      const axis = e >> 2;
      const [s, t2] = [e & 1, (e >> 1) & 1];
      const a = axis === 0 ? [0, s, t2] : axis === 1 ? [s, 0, t2] : [s, t2, 0];
      const b = [...a];
      b[axis] = 1;
      const [fa, fb] = [field[at(i + a[0], j + a[1], k + a[2])], field[at(i + b[0], j + b[1], k + b[2])]];
      if (fa < 0 === fb < 0) continue;
      const h = fa / (fa - fb);
      p.add(V(mix(a[0], b[0], h), mix(a[1], b[1], h), mix(a[2], b[2], h)));
      n++;
    }
    p.divideScalar(n || 1).add(V(i, j, k)).multiplyScalar(S).add(box.min);
    let dir = normal(p);
    p.addScaledVector(dir, -far(p.x, p.y, p.z));
    dir = normal(p);
    const near = far(p.x + dir.x * 0.5, p.y + dir.y * 0.5, p.z + dir.z * 0.5) / 0.5; // how open it is here: creases are dark
    const wide = far(p.x + dir.x * 1.6, p.y + dir.y * 1.6, p.z + dir.z * 1.6) / 1.6;
    const shade = (0.32 + 0.68 * clamp(near)) * (0.55 + 0.45 * clamp(wide));
    const top = smooth(dir.z, 0.25, 0.6) * smooth(p.y, 1.1, 1.7);
    const c = GLOVE.clone().lerp(PANEL, top);
    const [q, qn] = [p.clone().applyMatrix4(flip), dir.clone().applyMatrix3(turn).normalize()];
    // The grain is projected from the side the eyes are on, so it never smears where it can be seen.
    const made = { id: out.point(q, qn, c, shade, (p.x + p.z * 0.6) * 0.62, (p.y - p.z * 0.6) * 0.62), n: qn };
    cells.set(key, made);
    return made;
  };
  const quad = (cs: { id: number; n: THREE.Vector3 }[], turned: boolean) => {
    if (cs.every((c) => c.n.z < (mirror ? -0.1 : -0.35))) return; // the side nobody ever sees
    const [a, b, c, d] = turned !== mirror ? [cs[3], cs[2], cs[1], cs[0]] : cs;
    out.face(a.id, b.id, c.id);
    out.face(a.id, c.id, d.id);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const inside = field[at(i, j, k)] < 0;
    if (inside !== field[at(i + 1, j, k)] < 0) quad([cell(i, j - 1, k - 1), cell(i, j, k - 1), cell(i, j, k), cell(i, j - 1, k)], !inside);
    if (inside !== field[at(i, j + 1, k)] < 0) quad([cell(i - 1, j, k - 1), cell(i - 1, j, k), cell(i, j, k), cell(i, j, k - 1)], !inside);
    if (inside !== field[at(i, j, k + 1)] < 0) quad([cell(i - 1, j - 1, k), cell(i, j - 1, k), cell(i, j, k), cell(i - 1, j, k)], !inside);
  }

  // A seam: a row of stitches on the back of the hand.
  const seam = (points: [number, number][]) => {
    const path = new THREE.CatmullRomCurve3(points.map(([x, y]) => {
      let z = 5;
      for (let i = 0; i < 40 && far(x, y, z) > 0.01; i++) z -= far(x, y, z) * 0.8;
      return V(x, y, z);
    }));
    const n = points.length * 8;
    path.getPoints(n).forEach((p, i, line) => {
      if (i === n || i % 2) return;
      const q = line[i + 1];
      const up = normal(p);
      const g = new THREE.PlaneGeometry(0.055, p.distanceTo(q) * 0.85);
      const y = q.clone().sub(p).normalize();
      const x = y.clone().cross(up).normalize();
      const place = new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(p.clone().lerp(q, 0.5).addScaledVector(up, 0.03));
      out.add(g, STITCH, flip.clone().multiply(place), () => 0.8);
    });
  };
  for (const [i, j] of [[0, 1], [1, 2], [2, 3]]) {
    const [a, b] = [fingers[i].knuckle, fingers[j].knuckle];
    const x = (a[0] + b[0]) / 2;
    const y = Math.min(a[1], b[1]);
    seam([[x * 0.72, 2.6], [x * 0.82, y * 0.6], [x * 0.95, y - 1.1]]);
  }

  // Moulded guards over the knuckles and the first joints.
  fingers.forEach((f, i) => {
    const [first] = digits[i];
    const guard = (p: THREE.Vector3, bend: number, w: number, h: number, high: number, r: number) => {
      const y = lean(f, bend);
      const x = V(1, -f.splay, 0).normalize();
      const z = x.clone().cross(y).normalize();
      const place = new THREE.Matrix4().makeBasis(x, y, z).setPosition(p.clone().addScaledVector(z, r));
      const g = new THREE.SphereGeometry(1, 12, 4, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2);
      const pos = g.getAttribute("position");
      for (let n = 0; n < pos.count; n++) { // rounder than a box, squarer than a ball
        const q = new THREE.Vector3().fromBufferAttribute(pos, n);
        const square = Math.pow(Math.abs(q.x) ** 3.4 + Math.abs(q.y) ** 3.4 + Math.abs(q.z) ** 3.4, -1 / 3.4);
        q.multiplyScalar(square);
        pos.setXYZ(n, q.x * w, q.y * h, q.z * high - 0.12);
      }
      g.computeVertexNormals();
      out.add(g, GUARD, flip.clone().multiply(place));
    };
    guard(first.a.clone().add(V(0, -0.35, 0)), 0.12, f.r * 0.8, f.r * 1.05, 0.36, f.r * 1.14);
    guard(first.a.clone().lerp(first.b, 0.6), f.bend[0], f.r * 0.62, f.r * 0.95, 0.3, f.r * 1.0);
  });
}

/* ---------- sleeves ---------- */

/** How far the cloth stands off the arm: slack folds that run across it, sharper towards the cuff. */
function folds(y: number, a: number, cuff: number) {
  const near = Math.exp(-Math.max(0, cuff - y) / 5);
  const wave = (f: number, turn: number, shift: number) => {
    const s = 0.5 + 0.5 * Math.sin(y * f + Math.sin(a * 1.0 + shift) * turn + Math.sin(a * 2.3 + shift * 2 + y * 0.21) * 0.9);
    return s * s * s;
  };
  return wave(1.05, 2.6, 0.4) * (0.5 - 0.2 * near) + wave(1.9, -1.7, 2.1) * 0.24 + wave(3.1, 1.2, 4) * 0.2 * near + 0.16 * Math.sin(y * 0.33 + a * 2);
}

type Arm = { from: number; cuff: number; r: number; rows: number; sides: number; arc: [number, number]; shade?: (p: THREE.Vector3) => number };
/** A sleeve along y, from the elbow side to its cuff, with the glove's own cuff coming out of it. */
function sleeve({ from, cuff, r, rows, sides, arc, shade = () => 1 }: Arm, out: Shape) {
  const ring = (y: number, a: number, extra: number) => {
    const w = r * (1 + 0.017 * Math.max(0, cuff - y)) + extra;
    return V(Math.sin(a) * w, y, Math.cos(a) * (w * 0.84));
  };
  const as = range(arc[0], arc[1], sides);
  const hem = cuff - 1.9;
  const cloth = (y: number, a: number) => ring(y, a, y > hem ? 0.12 + 0.05 * Math.sin(a * 9) : folds(y, a, hem) * smooth(hem + 0.4 - y, 0, 1.4));
  out.skin(range(from, hem, rows), as, cloth, (y, a, p) => [CLOTH, (0.5 + 0.62 * clamp(folds(y, a, hem) / 0.75)) * shade(p)]);
  // The hem: a double band of cloth, turned in at its end.
  const band = (y: number, a: number) => ring(y, a, 0.16 - 2.2 * smooth(y, cuff - 0.12, cuff + 0.25) + 0.12 * smooth(hem + 0.25 - y, -0.25, 0.2) * -1);
  out.skin([hem - 0.05, hem + 0.12, hem + 0.3, mix(hem, cuff, 0.5), cuff - 0.25, cuff - 0.05, cuff + 0.03, cuff + 0.1, cuff + 0.2], as, band, (y, _a, p) => [CUFF, (y > cuff ? 0.35 : y < hem + 0.1 ? 0.55 : 1.15) * shade(p)]);
  for (const y of [hem + 0.36, cuff - 0.34]) { // stitches along it
    for (const a of range(arc[0], arc[1], sides * 1.4)) {
      if (Math.cos(a) < 0) continue;
      const p = band(y, a);
      const g = new THREE.PlaneGeometry(0.2, 0.06);
      out.add(g, STITCH, new THREE.Matrix4().makeRotationY(a).setPosition(p.x * 1.004, y, p.z * 1.004 + 0.012), () => 0.62 * shade(p));
    }
  }
  // The glove's cuff, and the tab that closes it.
  const glove = (y: number, a: number) => {
    const w = mix(3.75, 3.25, smooth(y, cuff - 0.5, cuff + 2.2)) + 0.07 * Math.sin(y * 5 + a) - 0.7 * smooth(y, cuff + 2.05, cuff + 2.35);
    return V(Math.sin(a) * w, y, Math.cos(a) * w * 0.78);
  };
  out.skin([...range(cuff - 0.6, cuff + 1.95, 7), cuff + 2.1, cuff + 2.2, cuff + 2.35], as, glove, (y, _a, p) => [GLOVE, (y < cuff + 0.35 ? 0.4 : 1) * shade(p)], 0.3);
  const tab = (y: number, a: number) => {
    const lift = Math.min(smooth(y, cuff + 0.62, cuff + 0.74), smooth(cuff + 1.66 - y, 0, 0.12), smooth(a, -0.62, -0.55), 1);
    return glove(cuff + 1.1, a).setY(y).multiply(V(1 + 0.06 * lift, 1, 1 + 0.06 * lift));
  };
  out.skin([0.6, 0.68, 0.76, 1.1, 1.5, 1.6, 1.68].map((d) => cuff + d), [-0.64, -0.58, -0.52, -0.2, 0.1, 0.4, 0.7, 1, 1.3, 1.6, 1.9], tab, (_y, a, p) => [a < -0.3 ? AMBER : RUBBER, (a < -0.3 ? 0.55 : 1.5) * shade(p)]);
}

/* ---------- the device ---------- */

function rounded(w: number, h: number, r: number, path: THREE.Path = new THREE.Shape()) {
  const [x, y] = [w / 2, h / 2];
  path.moveTo(-x + r, -y).lineTo(x - r, -y).absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  path.lineTo(x, y - r).absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  path.lineTo(-x + r, y).absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  path.lineTo(-x, -y + r).absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return path;
}
const slab = (shape: THREE.Shape, deep: number, bevel: number, curve = 5) =>
  new THREE.ExtrudeGeometry(shape, { depth: deep, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: curve });

/** The case, straps and buckles. The glass lies at z = 0; the arm runs behind it, through `arm`. */
function device(arm: THREE.Matrix4, armR: number, out: Shape) {
  const put = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
  const [w, h] = [SCREEN.w + 1.9, SCREEN.h + 2.5];
  out.add(slab(rounded(w, h, 1.35) as THREE.Shape, 1.2, 0.2), CASE, put(0, 0, -1.62));
  const rim = rounded(w - 0.5, h - 0.5, 1.15) as THREE.Shape;
  rim.holes.push(rounded(SCREEN.w, SCREEN.h, 0.55, new THREE.Path()));
  out.add(slab(rim, 0.26, 0.07), RUBBER, put(0, 0, -0.16), (p) => (Math.abs(p.x) < SCREEN.w / 2 + 0.1 && Math.abs(p.y) < SCREEN.h / 2 + 0.1 ? 0.6 : 1.7));
  for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { // corner bumpers, each with a screw
    const bump = new THREE.Shape();
    const [a, b, r] = [2.5, 2.5, 1.45];
    bump.moveTo(-a, 0).lineTo(-r, 0).absarc(-r, -r, r, Math.PI / 2, 0, true).lineTo(0, -b).lineTo(-0.72, -b + 0.35).lineTo(-0.72, -r).absarc(-r, -r, r - 0.72, 0, Math.PI / 2, false).lineTo(-a + 0.35, -0.72).closePath();
    const turn = new THREE.Matrix4().makeRotationZ(x > 0 && y > 0 ? 0 : x < 0 && y > 0 ? Math.PI / 2 : x < 0 ? Math.PI : -Math.PI / 2);
    out.add(slab(bump, 1.55, 0.12, 3), RUBBER, put((x * (w + 0.36)) / 2, (y * (h + 0.36)) / 2, -1.55).multiply(turn), () => 1.5);
    const screw = put(x * (w / 2 - 0.62), y * (h / 2 - 0.62), 0.17);
    out.add(new THREE.CylinderGeometry(0.2, 0.23, 0.12, 10).rotateX(Math.PI / 2), METAL, screw);
    out.add(new THREE.BoxGeometry(0.28, 0.055, 0.02), RUBBER, screw.clone().multiply(put(0, 0, 0.062)).multiply(new THREE.Matrix4().makeRotationZ(x + y * 0.4)), () => 0.5);
  }
  for (const [y, long] of [[3.1, 1.5], [1.1, 1.5]]) out.add(new RoundedBoxGeometry(0.34, long, 0.62, 1, 0.12), RUBBER, put(w / 2 + 0.05, y, -0.95), () => 1.9);
  out.add(new RoundedBoxGeometry(0.34, 1.9, 0.62, 1, 0.12), AMBER, put(-w / 2 - 0.05, 2.2, -0.95));
  for (let i = -3; i <= 3; i++) out.add(new THREE.BoxGeometry(0.2, 0.09, 0.03), RUBBER, put(i * 0.32, h / 2 - 0.6, 0.175), () => 0.3); // the speaker
  out.add(new RoundedBoxGeometry(2.4, 0.3, 0.1, 1, 0.05), METAL, put(0, -h / 2 + 0.62, 0.16), () => 0.55);
  out.add(new THREE.CylinderGeometry(0.42, 0.5, 1.1, 12), RUBBER, put(w / 2 - 2.9, h / 2 + 0.42, -0.95), () => 1.5); // the aerial
  out.add(new THREE.CapsuleGeometry(0.3, 1.5, 2, 8), RUBBER, put(w / 2 - 2.9, h / 2 + 1.6, -0.95), () => 1.8);
  out.add(new THREE.CylinderGeometry(0.33, 0.33, 0.12, 12), AMBER, put(w / 2 - 2.9, h / 2 + 1.25, -0.95));
  out.add(new RoundedBoxGeometry(w - 2.2, h - 2.4, 2.4, 1, 0.5), RUBBER, put(0, 0, -2.6)); // the cradle it sits in

  for (const y of [-4.5, 4.2]) { // two straps round the sleeve, each with a buckle on the left
    const ring = (u: number, a: number) => {
      const edge = 0.2 * Math.min(1, 6 * Math.min(u, 1 - u));
      return V(Math.sin(a) * (armR + 0.5 + edge), y + (u - 0.5) * 2.5, Math.cos(a) * ((armR + 0.5) * 0.84 + edge)).applyMatrix4(arm);
    };
    out.skin([0, 0.08, 0.17, 0.5, 0.83, 0.92, 1], range(-2.2, 2.2, 20), ring, (u, _a) => [RUBBER, u < 0.1 || u > 0.9 ? 1 : 2.1]);
    for (const side of [-1, 1]) { // the lugs that carry the strap
      out.add(new RoundedBoxGeometry(1.1, 2.9, 1.3, 1, 0.24), CASE, put(side * (w / 2 + 0.25), y, -1.75), () => 1.2);
      out.add(new THREE.CylinderGeometry(0.16, 0.16, 3.05, 8), METAL, put(side * (w / 2 + 0.55), y, -1.35));
    }
    const at = arm.clone().multiply(new THREE.Matrix4().makeRotationY(-1.02).setPosition(Math.sin(-1.02) * (armR + 0.85), y, Math.cos(-1.02) * (armR + 0.85) * 0.84));
    const frame = rounded(1.9, 3.1, 0.3) as THREE.Shape;
    frame.holes.push(rounded(1.2, 2.45, 0.15, new THREE.Path()));
    out.add(slab(frame, 0.12, 0.05, 2), METAL, at);
    out.add(new RoundedBoxGeometry(1.5, 0.22, 0.16, 1, 0.05), METAL, at.clone().multiply(put(0.15, 0, 0.2)));
  }
}

/* ---------- cloth, light and colour ---------- */

/** Woven cloth, as the bumps on it: threads over and under each other. */
function weave() {
  const S = 128;
  const high = (x: number, y: number) => {
    const [u, v] = [(x / S) * 16, (y / S) * 16];
    const over = (Math.floor(u) + Math.floor(v)) % 2 === 0;
    const [across, along] = over ? [v % 1, u % 1] : [u % 1, v % 1];
    return Math.sin(across * Math.PI) * (0.65 + 0.35 * Math.sin(along * Math.PI));
  };
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = V(high((x + S - 1) % S, y) - high((x + 1) % S, y), high(x, (y + S - 1) % S) - high(x, (y + 1) % S), 1.1).normalize();
    data.set([n.x * 127 + 128, n.y * 127 + 128, n.z * 127 + 128, 255], (y * S + x) * 4);
  }
  const t = new THREE.DataTexture(data, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** A soft light of its own that goes with the eyes, so the arm can be read in the darkest corner and with no reflections. */
function lit(m: THREE.MeshStandardMaterial, shine: number) {
  m.fog = false;
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace("#include <emissivemap_fragment>", `
      {
        vec3 eye = normalize( vViewPosition );
        vec3 key = normalize( vec3( -0.45, 0.75, 0.5 ) );
        float up = 0.5 + 0.5 * dot( normal, key );
        float rim = pow( 1.0 - clamp( dot( normal, eye ), 0.0, 1.0 ), 3.0 );
        float spot = pow( clamp( dot( normal, normalize( key + eye ) ), 0.0, 1.0 ), 28.0 );
        totalEmissiveRadiance += diffuseColor.rgb * ( 0.1 + 0.75 * up * up ) * vec3( 0.86, 0.95, 1.08 );
        totalEmissiveRadiance += ( diffuseColor.rgb + 0.02 ) * rim * vec3( 0.25, 0.5, 0.62 );
        totalEmissiveRadiance += ( diffuseColor.rgb * 1.5 + 0.03 ) * spot * ${shine.toFixed(2)};
      }`);
  };
  m.customProgramCacheKey = () => `wrist${shine}`;
  return m;
}

/* ---------- the whole thing ---------- */

const LEAN = new THREE.Matrix4().makeTranslation(0, 0, -7.2).multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.1, 0, -0.27)));
const ELBOW = V(0, -25, 0).applyMatrix4(LEAN); // the left arm swings around here, in the device's own space
const HELD = { at: V(0.002, -0.027, -0.214), turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.09, 0.03, 0.035)) };
const TIP = V(0.9, -2.6, 0); // where the finger lands on the glass, in centimetres

export class Wrist {
  readonly root = new THREE.Group();
  private left = new THREE.Group();
  private right = new THREE.Group();
  private patch: THREE.Mesh;
  private canvas = document.createElement("canvas");
  private ink: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;
  private trash: { dispose(): void }[] = [];
  private tip = V(0, 0, 0); // the tip of the right index finger, in its own hand's space
  private low = { at: V(-0.3, -0.5, -0.06), turn: new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.05, 0.3, -0.3)) };

  constructor() {
    this.canvas.width = SCREEN.px;
    this.canvas.height = SCREEN.py;
    this.ink = this.canvas.getContext("2d")!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const threads = weave();
    const soft = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, normalMap: threads, normalScale: new THREE.Vector2(0.55, 0.55) }), 0.12);
    const hard = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.15 }), 0.9);
    const glass = new THREE.MeshBasicMaterial({ map: this.texture, color: 0xf0f0f0, toneMapped: false, fog: false });
    this.trash.push(threads, soft, hard, glass, this.texture);

    // The left arm. Its cloth is darker where the device lies on it.
    const under = (p: THREE.Vector3) => {
      const q = p.clone().applyMatrix4(LEAN);
      const off = Math.hypot(Math.max(0, Math.abs(q.x) - 5.2), Math.max(0, Math.abs(q.y) - 7.6));
      return 0.38 + 0.62 * smooth(off, 0, 3.4);
    };
    const arm = new Shape();
    sleeve({ from: -26, cuff: 9.9, r: 5.1, rows: 36, sides: 22, arc: [-1.9, 1.9], shade: under }, arm);
    hand({
      fingers: [
        { knuckle: [3.05, 8.6, 0.05], long: [4.5, 2.6, 2.1], r: 1.0, bend: [0.42, 1.35, 1.95], splay: 0.1 },
        { knuckle: [1.02, 9.0, 0.4], long: [4.9, 3.0, 2.2], r: 1.04, bend: [0.5, 1.5, 2.1], splay: 0.02 },
        { knuckle: [-1.02, 8.6, 0.25], long: [4.6, 2.8, 2.2], r: 0.99, bend: [0.58, 1.6, 2.2], splay: -0.05 },
        { knuckle: [-2.9, 7.7, -0.25], long: [3.7, 2.1, 1.9], r: 0.87, bend: [0.62, 1.65, 2.25], splay: -0.13 },
      ],
      thumb: [[2.0, 1.8, -0.9], [4.3, 4.6, -1.6], [5.2, 7.7, -2.3], [4.6, 10.2, -3.0]],
    }, arm, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.3, 0, -0.1)).setPosition(0, 12.5, -0.1), false, 0.56);
    const cloth = new THREE.Mesh(arm.build().applyMatrix4(LEAN), soft);
    const kit = new Shape();
    device(LEAN, 5.2, kit);
    const face = new THREE.ShapeGeometry(rounded(SCREEN.w, SCREEN.h, 0.55) as THREE.Shape, 5);
    const [at, uv] = [face.getAttribute("position"), face.getAttribute("uv")];
    for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / SCREEN.w + 0.5, at.getY(i) / SCREEN.h + 0.5);
    this.left.add(cloth, new THREE.Mesh(kit.build(), hard), new THREE.Mesh(face, glass));

    // The right hand, pointing.
    const other = new Shape();
    const index: Finger = { knuckle: [3.05, 8.6, 0.05], long: [4.7, 2.8, 2.1], r: 0.98, bend: [0.16, 0.42, 0.62], splay: 0.03 };
    hand({
      fingers: [
        index,
        { knuckle: [1.02, 8.9, 0.35], long: [4.8, 2.9, 2.1], r: 1.03, bend: [1.3, 2.75, 3.5], splay: 0.02 },
        { knuckle: [-1.02, 8.5, 0.2], long: [4.5, 2.7, 2.1], r: 0.98, bend: [1.4, 2.85, 3.6], splay: -0.02 },
        { knuckle: [-2.9, 7.6, -0.25], long: [3.6, 2.0, 1.8], r: 0.86, bend: [1.45, 2.9, 3.6], splay: -0.05 },
      ],
      thumb: [[2.0, 1.8, -1.0], [3.6, 4.6, -2.4], [3.1, 7.4, -3.7], [1.6, 9.2, -4.3]],
    }, other, new THREE.Matrix4(), true, 0.6);
    const cut = new Shape();
    sleeve({ from: -17, cuff: -3, r: 4.7, rows: 12, sides: 12, arc: [-2, 2] }, cut);
    const tip = V(...index.knuckle);
    index.long.forEach((long, i) => tip.addScaledVector(lean(index, index.bend[i]), long));
    this.tip.set(-tip.x, tip.y, tip.z).addScaledVector(V(0, Math.cos(1), -Math.sin(1)), 0.78);
    this.right.add(new THREE.Mesh(mergeGeometries([other.build(), cut.build()]), soft));

    const white = lit(new THREE.MeshStandardMaterial({ color: 0xe8eef2, roughness: 0.6 }), 0.2);
    this.trash.push(white);
    this.patch = new THREE.Mesh(new THREE.CylinderGeometry(1.05, 1.05, 0.14, 24), white);
    this.patch.position.copy(this.tip);
    this.patch.visible = false;
    this.right.add(this.patch);

    this.left.scale.setScalar(0.01);
    this.right.scale.setScalar(0.01);
    this.root.add(this.left, this.right);
    this.root.traverse((o) => {
      o.frustumCulled = false; // it is always right in front of the eyes, and its boxes are never measured again
      if (o instanceof THREE.Mesh) this.trash.push(o.geometry);
    });
    this.root.name = "wrist";
    this.draw((ctx, w, h) => drawLink(ctx, w, h, "DOOR 1", "link", 0));
    this.pose(0, 0);
  }

  /**
   * k: 0 out of sight, 1 held up in front of the eyes; it eases by itself, so move k evenly (about 0.9 s looks natural).
   * tap: 0 the right hand is away, 0.6 the finger waits above the glass, 1 it touches. For several taps go 0.6 - 1 - 0.6.
   */
  pose(k: number, clock: number, tap = 0) {
    k = clamp(k);
    this.root.visible = k > 0;
    this.left.visible = true;
    this.patch.visible = false;
    if (!k) return;
    const rise = smooth(k, 0, 0.92); // the elbow brings it up, then the wrist turns the screen to the eyes
    const roll = 1 - smooth(k, 0.22, 1);
    const calm = 0.35 + 0.65 * rise;
    const press = smooth(tap, 0.6, 1);

    const turn = this.low.turn.clone().slerp(HELD.turn, rise);
    const axis = V(0, 1, 0).transformDirection(LEAN);
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(axis, -1.15 * roll));
    turn.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(
      (Math.sin(clock * 1.15) * 0.008 - press * 0.012) * calm, Math.sin(clock * 0.8 + 1) * 0.01 * calm, Math.sin(clock * 0.63) * 0.008 * calm)));
    const elbow = ELBOW.clone().multiplyScalar(0.01);
    const end = HELD.at.clone().add(elbow.clone().applyQuaternion(HELD.turn));
    const joint = this.low.at.clone().lerp(end, rise);
    joint.x += Math.sin(rise * Math.PI) * -0.03; // it swings out a little on its way
    joint.y += Math.sin(clock * 1.7) * 0.0012 * calm;
    this.left.quaternion.copy(turn);
    this.left.position.copy(joint).sub(elbow.applyQuaternion(turn));

    const come = smooth(tap, 0, 0.6);
    this.right.visible = come > 0;
    if (!come) return;
    const point = TIP.clone().add(V(0.35 * (1 - press), -0.3 * (1 - press), 2.1 * (1 - press) + 0.02)).multiplyScalar(0.01).applyQuaternion(turn).add(this.left.position);
    point.add(V(0.16, -0.24, 0.06).multiplyScalar(1 - come));
    this.right.quaternion.setFromEuler(new THREE.Euler(-0.62 + 0.07 * press + (1 - come) * 0.5, 0.12, 0.5 - (1 - come) * 0.4, "ZYX"));
    this.right.position.copy(point).sub(this.tip.clone().multiplyScalar(0.01).applyQuaternion(this.right.quaternion));
  }

  /** Only the right hand, with a sleep patch on its finger: 0 out of sight, 1 as far forward as the arm goes. */
  reach(k: number) {
    this.root.visible = this.right.visible = this.patch.visible = k > 0;
    this.left.visible = false;
    if (k <= 0) return;
    const e = smooth(k);
    this.right.quaternion.setFromEuler(new THREE.Euler(-1.0 - 0.12 * e, 0.1, 0.42 - 0.12 * e, "ZYX"));
    this.right.position.lerpVectors(V(0.2, -0.42, -0.2), V(0.015, 0.0, -0.47), e).sub(this.tip.clone().multiplyScalar(0.01).applyQuaternion(this.right.quaternion));
  }

  /** Paints the screen. Call it only when the picture changes: every call sends the picture to the graphics card. */
  draw(paint: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
    this.ink.save();
    paint(this.ink, SCREEN.px, SCREEN.py);
    this.ink.restore();
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.root.removeFromParent();
    for (const x of this.trash) x.dispose();
  }
}

/* ---------- what is on the screen ---------- */

const CODE = "ui-monospace, 'Cascadia Code', Consolas, monospace";
const TEXT = "Inter, 'Segoe UI', system-ui, sans-serif";

/** The unit is reaching for a door or a camera (k: 0 to 1, how far it is), or has just opened it (k: 0 to 1, the padlock springs open). English in both languages, like the card. */
export function drawLink(ctx: CanvasRenderingContext2D, w: number, h: number, name: string, state: "link" | "open", k: number, word = "OPEN") {
  k = clamp(k);
  const open = state === "open";
  const main = open ? "#3ddc8f" : "#f2b33d";
  const u = w / 100;
  const middle = h * 0.44;
  ctx.fillStyle = "#0b1016";
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w / 2, middle, 0, w / 2, middle, w * 0.75);
  glow.addColorStop(0, open ? "rgba(61,220,143,0.2)" : "rgba(98,200,245,0.13)");
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "rgba(139,151,167,0.16)"; // a grid of dots
  for (let y = 16 * u; y < h - 14 * u; y += 6.25 * u) for (let x = 6.25 * u; x < w; x += 6.25 * u) ctx.fillRect(x - 1, y - 1, 2, 2);

  // The row at the top, like the one on the page.
  ctx.fillStyle = "#111923";
  ctx.fillRect(0, 0, w, 11.5 * u);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillStyle = main;
  ctx.font = `700 ${4.6 * u}px ${TEXT}`;
  ctx.fillText(name, 5 * u, 6 * u);
  ctx.textAlign = "right";
  ctx.fillStyle = "#8b97a7";
  ctx.font = `600 ${3.6 * u}px ${CODE}`;
  ctx.fillText("PIA WRIST UNIT", 95 * u, 6 * u);

  // The ring: ticks that fill up, and a beam that turns while it looks for the lock.
  const R = 31 * u;
  ctx.save();
  ctx.translate(w / 2, middle);
  ctx.lineCap = "round";
  const done = open ? 1 : k;
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const on = i / 60 < done;
    const long = (i % 5 ? 3.2 : 5) * u;
    ctx.strokeStyle = on ? main : "rgba(139,151,167,0.28)";
    ctx.lineWidth = 0.95 * u;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * R, Math.sin(a) * R);
    ctx.lineTo(Math.cos(a) * (R + long), Math.sin(a) * (R + long));
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(139,151,167,0.25)";
  ctx.lineWidth = 0.5 * u;
  for (const r of [0.88, 0.62]) {
    ctx.beginPath();
    ctx.arc(0, 0, R * r, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (!open) {
    const a = k * Math.PI * 5 - Math.PI / 2;
    const beam = ctx.createConicGradient(a - 1.3, 0, 0);
    beam.addColorStop(0, "rgba(98,200,245,0)");
    beam.addColorStop(1.3 / (Math.PI * 2), "rgba(98,200,245,0.42)");
    beam.addColorStop(1.3 / (Math.PI * 2) + 0.001, "rgba(98,200,245,0)");
    beam.addColorStop(1, "rgba(98,200,245,0)");
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.arc(0, 0, R * 0.88, 0, Math.PI * 2);
    ctx.fill();
  } else {
    const wave = 1 - (1 - k) ** 3;
    ctx.strokeStyle = `rgba(61,220,143,${0.7 * (1 - wave)})`;
    ctx.lineWidth = 1.4 * u;
    ctx.beginPath();
    ctx.arc(0, 0, R + (6 + 16 * wave) * u, 0, Math.PI * 2);
    ctx.stroke();
  }

  // The padlock.
  const spring = open ? smooth(k, 0, 0.45) + Math.sin(clamp(k / 0.7) * Math.PI) * 0.14 : 0;
  ctx.strokeStyle = ctx.fillStyle = open ? main : "#e6ebf1";
  ctx.lineWidth = 3.1 * u;
  ctx.save();
  ctx.translate(6.2 * u, -2 * u); // the shackle swings around its right leg
  ctx.rotate(spring * 0.5);
  ctx.translate(-6.2 * u, -spring * 3 * u);
  ctx.beginPath();
  ctx.moveTo(-6.2 * u, open ? -4 * u : 0);
  ctx.lineTo(-6.2 * u, -7 * u);
  ctx.arc(0, -7 * u, 6.2 * u, Math.PI, 0);
  ctx.lineTo(6.2 * u, 3 * u);
  ctx.stroke();
  ctx.restore();
  ctx.beginPath();
  ctx.roundRect(-10.5 * u, -2 * u, 21 * u, 16.5 * u, 2.6 * u);
  ctx.fill();
  ctx.fillStyle = "#0b1016";
  ctx.beginPath();
  ctx.arc(0, 4.6 * u, 2.1 * u, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-0.9 * u, 5 * u, 1.8 * u, 5 * u);
  ctx.restore();

  ctx.textAlign = "center";
  ctx.fillStyle = open ? main : "#e6ebf1";
  ctx.font = `700 ${open ? 9 * u : 7.4 * u}px ${TEXT}`;
  ctx.fillText(open ? `${name} ${word}` : `Linking to ${name.toLowerCase()}`, w / 2, h * 0.79, w * 0.92);
  ctx.fillStyle = "#8b97a7";
  ctx.font = `600 ${4.6 * u}px ${CODE}`;
  ctx.fillText(open ? "LINK CLOSED" : k < 1 ? `${Math.round(k * 100)}%` : "LINKED", w / 2, h * 0.855);
  ctx.fillStyle = "rgba(139,151,167,0.22)";
  ctx.beginPath();
  ctx.roundRect(10 * u, h * 0.905, 80 * u, 1.5 * u, u);
  ctx.fill();
  ctx.fillStyle = main;
  ctx.beginPath();
  ctx.roundRect(10 * u, h * 0.905, Math.max(1.5 * u, 80 * u * done), 1.5 * u, u);
  ctx.fill();
}
