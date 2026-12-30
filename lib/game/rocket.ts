// The rocket in the silo: every station that says GO turns one of its glowing outlines into the real part. At the end it flies.

import * as THREE from "three";
import type { RocketPart } from "./levels.ts";
import { Satellite } from "./satellite.ts";
import { smoke } from "./textures.ts";

export const IGNITION = 1.8; // seconds of fire before it moves
export const CLIMB = 42; // seconds from lift-off to orbit
export const ORBIT = 25; // seconds in orbit before the flight log: the satellite comes out, and hears something
const RETREAT = 5; // seconds after the engine stopped: the satellite is out, the rocket leaves it
const HULL = [0.95, 9.05]; // from, to

/** How high the rocket is in the game, in metres, `up` seconds after lift-off. Slow off the pad, then faster and faster, and at the end it swings into its orbit without a jolt. */
export function heightAt(up: number) {
  up = Math.max(0, up);
  const slow = CLIMB - 16;
  const u = up < slow ? up : Math.min(up, CLIMB) - (Math.min(up, CLIMB) - slow) ** 2 / 32;
  const k = Math.min(1, u / 20);
  return 0.62 * u * u * (1 + 26 * (k * k * (3 - 2 * k)) ** 2);
}
const TOP = heightAt(CLIMB);
/** When a stage falls away (share of the flight): the first one high up, where the air is nearly gone. */
const FIRST = 0.42, LAST = 0.65;

/** Where the flight is, t seconds after ignition. The altitude is what one sees out of the window, as if the orbit were 408 km high. */
export function flightAt(t: number, stages: number) {
  const share = Math.max(0, Math.min(1, (t - IGNITION) / CLIMB));
  const drops = Array.from({ length: stages - 1 }, (_, i) => (stages < 3 ? FIRST : FIRST + ((LAST + 0.03 * Math.max(0, stages - 3) - FIRST) * i) / (stages - 2)));
  return {
    share, seconds: Math.round(share * 510), altitude: (408 * heightAt(t - IGNITION)) / TOP, speed: Math.round(27600 * share ** 1.5), fuel: 1 - share,
    dropped: drops.filter((d) => share >= d).length,
  };
}

type Piece = { real: THREE.Group; ghost: THREE.Group; k: number; on: boolean };

export class Rocket {
  readonly root = new THREE.Group();
  private pieces = new Map<RocketPart, Piece>();
  private names: THREE.Mesh[] = [];
  private flame = new THREE.Group();
  private burn = { value: 0 }; // the fire's own clock
  private fire = new THREE.PointLight(0xffa040, 0, 30, 1.4);
  private smoke: THREE.Sprite[] = [];
  private ghostLine = new THREE.LineBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.9, fog: false, toneMapped: false });
  private base: number;
  private sections: THREE.Group[] = [];
  private away: { g: THREE.Group; t: number; spin: number }[] = [];
  private stages = 3;
  private last = 0;
  private behind = 0; // how far it has backed away from the satellite
  private puffs: THREE.Sprite[] = []; // the small jets it does that with
  readonly paint: THREE.MeshPhysicalMaterial;
  readonly satellite: Satellite;

  constructor(x: number, y: number, z: number, scene: THREE.Scene, solved: RocketPart[]) {
    this.base = y;
    this.root.position.set(x, y, z);
    scene.add(this.root);
    const std = (color: number, roughness = 0.45, metalness = 0.25) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const white = (this.paint = new THREE.MeshPhysicalMaterial({ color: 0xc4c9ce, roughness: 0.42, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.08 })), dark = std(0x23282e, 0.6), steel = std(0x9aa6b3, 0.35, 0.8), red = std(0xd5402b), orange = std(0xe07a2c);
    const lit = (color: number) => new THREE.MeshBasicMaterial({ color });
    const tube = (top: number, bottom: number, h: number, open = false) => new THREE.CylinderGeometry(top, bottom, h, 40, 1, open);

    const piece = (name: RocketPart, build: (add: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => THREE.Mesh) => void, parent: THREE.Object3D = this.root) => {
      const p: Piece = { real: new THREE.Group(), ghost: new THREE.Group(), k: 0, on: false };
      build((g, m, px, py, pz) => {
        const mesh = new THREE.Mesh(g, m);
        mesh.position.set(px, py, pz);
        p.real.add(mesh);
        return mesh;
      });
      for (const c of p.real.children) {
        const line = new THREE.LineSegments(new THREE.EdgesGeometry((c as THREE.Mesh).geometry, 25), this.ghostLine);
        line.position.copy(c.position);
        line.rotation.copy(c.rotation);
        line.scale.copy(c.scale);
        p.ghost.add(line);
      }
      parent.add(p.real, p.ghost);
      this.pieces.set(name, p);
    };

    piece("fuel", (add) => {
      for (let i = 0; i < 3; i++) {
        add(tube(0.62, 0.62, 2.2), lit(0xffa63a), 0, 2.2 + i * 2.7, 0);
        add(tube(1.09, 1.09, 0.12), lit(0xffb54f), 0, 3.55 + i * 2.7, 0);
      }
    });
    piece("stages", (add) => {
      for (let i = 0; i < 3; i++) {
        add(tube(1.05, 1.05, 2.5), white, 0, 2.2 + i * 2.7, 0);
        add(tube(1.065, 1.065, 0.3), i === 1 ? orange : dark, 0, 1.15 + i * 2.7, 0);
      }
      add(tube(0.8, 1.05, 0.4), dark, 0, 0.75, 0);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        add(tube(0.2, 0.42, 0.7), steel, Math.sin(a) * 0.48, 0.3, Math.cos(a) * 0.48);
      }
    });
    piece("cabin", (add) => {
      add(tube(0.86, 1.05, 1.4), white, 0, 9.75, 0);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const w = add(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 20), lit(0xbff0ff), Math.sin(a) * 0.96, 9.85, Math.cos(a) * 0.96);
        w.rotation.order = "YXZ";
        w.rotation.set(Math.PI / 2, a, 0);
      }
    });
    piece("nose", (add) => {
      add(tube(0.03, 0.86, 1.9), red, 0, 11.4, 0);
      add(tube(0.88, 0.88, 0.1), dark, 0, 10.48, 0);
    });
    piece("antenna", (add) => {
      add(tube(0.02, 0.035, 1.1), steel, 0, 12.85, 0);
      add(new THREE.SphereGeometry(0.07, 14, 10), lit(0x3ddc8f), 0, 13.4, 0);
      const dish = add(new THREE.SphereGeometry(0.34, 24, 10, 0, Math.PI * 2, 0, 1), steel, 0, 8.7, 1.25);
      dish.rotation.x = -Math.PI / 2;
      (dish.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    });
    piece("fins", (add) => {
      const s = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(1.15, -0.65), new THREE.Vector2(1.15, 0.35), new THREE.Vector2(0, 2.3)]);
      const g = new THREE.ExtrudeGeometry(s, { depth: 0.1, bevelEnabled: false });
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        add(g, red, Math.cos(a) * 1.02, 0.95, -Math.sin(a) * 1.02).rotation.y = a;
      }
    });

    this.satellite = new Satellite(red, steel);
    this.root.add(this.satellite.root);

    // The tower stays on the ground, and so does its clock.
    const tower = new THREE.Group();
    tower.position.set(x, y, z);
    scene.add(tower);
    const beams: THREE.Matrix4[] = [];
    const bar = (w: number, h: number, d: number, px: number, py: number, pz: number) => beams.push(new THREE.Matrix4().makeScale(w, h, d).setPosition(px, py, pz));
    for (const [px, pz] of [[2.5, -2], [3.5, -2], [2.5, -3], [3.5, -3]]) bar(0.12, 15, 0.12, px, 7.5, pz);
    for (let i = 0; i < 11; i++) {
      const h = 0.7 + i * 1.4;
      for (const pz of [-2, -3]) bar(1.1, 0.08, 0.08, 3, h, pz);
      for (const px of [2.5, 3.5]) bar(0.08, 0.08, 1.1, px, h, -2.5);
    }
    const frame = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), orange, beams.length);
    beams.forEach((m, i) => frame.setMatrixAt(i, m));
    const pad = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.3, 4.6), dark);
    pad.position.y = -0.35;
    tower.add(frame, pad);
    piece("clock", (add) => {
      for (const [px, pz, turn] of [[3, -1.86, 0], [3, -3.14, Math.PI], [2.36, -2.5, -Math.PI / 2], [3.64, -2.5, Math.PI / 2]] as const) {
        const m = add(new THREE.PlaneGeometry(1.5, 0.62), new THREE.MeshBasicMaterial({ map: clockFace() }), px, 7.4, pz);
        m.rotation.y = turn;
      }
    }, tower);

    // Fire and smoke, asleep until lift-off.
    for (const [r, h, edge, core, soft, power] of [[1, 8.5, 0xff4a12, 0xffa348, 1.6, 1.5], [0.62, 5.2, 0xff9a3c, 0xfff0cf, 1.1, 3.2]] as const) this.flame.add(new THREE.Mesh(plume(r, h), burning(this.burn, edge, core, soft, power)));
    this.flame.visible = false;
    this.root.add(this.flame);
    this.fire.position.y = -1.5;
    this.fire.visible = false; // even a light at zero costs time in every pixel
    this.root.add(this.fire);
    const puff = smoke();
    for (let i = 0; i < 90; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xc9b8a8, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      s.visible = false;
      scene.add(s);
      this.smoke.push(s);
    }

    for (let i = 0; i < 12; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xdfe8f4, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      s.visible = false;
      this.root.add(s);
      this.puffs.push(s);
    }

    for (const [name, p] of this.pieces) {
      p.on = solved.includes(name);
      p.k = p.on ? 1 : 0;
      this.pose(p);
    }
  }

  private pose(p: Piece) {
    p.real.visible = p.k > 0;
    p.ghost.visible = p.k < 1;
    const e = 1 - (1 - p.k) ** 3;
    p.real.position.y = (1 - e) * 2.2; // comes down into its place
  }

  add(name: RocketPart) {
    this.pieces.get(name)!.on = true;
  }

  get lights() {
    return this.fire.visible;
  }

  /** The engines' light. */
  lit(on: boolean) {
    this.fire.visible = on;
  }

  /** Before the flight: the hull as separate stages, as many as the student counted. */
  split(stages: number) {
    this.stages = Math.max(1, Math.min(6, stages));
    this.lit(true);
    const hull = this.pieces.get("stages")!.real;
    const engine = hull.children.slice(6); // the skirt and the three nozzles
    for (const m of hull.children.slice(0, 6)) {
      m.removeFromParent();
      (m as THREE.Mesh).geometry.dispose();
    }
    const h = (HULL[1] - HULL[0]) / this.stages;
    const dark = new THREE.MeshStandardMaterial({ color: 0x23282e, roughness: 0.6 });
    const orange = new THREE.MeshStandardMaterial({ color: 0xe07a2c, roughness: 0.45, metalness: 0.25 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa6b3, roughness: 0.3, metalness: 0.85, side: THREE.DoubleSide });
    for (let i = 0; i < this.stages; i++) {
      const g = new THREE.Group();
      const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number) => {
        const mesh = new THREE.Mesh(geo, m);
        mesh.position.y = HULL[0] + h * i + y;
        g.add(mesh);
      };
      add(new THREE.CylinderGeometry(1.05, 1.05, h - 0.02, 40), this.paint, h / 2);
      add(new THREE.CylinderGeometry(1.065, 1.065, 0.24, 40, 1, true), i % 2 ? orange : dark, 0.14);
      if (i) add(new THREE.CylinderGeometry(0.28, 0.62, 0.75, 28, 1, true), steel, -0.36); // this stage's own engine, seen once the one below is gone
      this.root.add(g);
      this.sections.push(g);
    }
    for (const p of [...engine, ...this.pieces.get("fins")!.real.children]) this.sections[0].add(p);
    this.pieces.get("fuel")!.real.visible = false; // inside the hull
  }

  /** The point on the hull where the camera is bolted on, and where it looks: down along the rocket. */
  mount(from: THREE.Vector3, to: THREE.Vector3) {
    this.root.updateMatrixWorld();
    this.root.localToWorld(from.set(2.1, 10.6, 1.5));
    this.root.localToWorld(to.set(0.35, -6, 0.1));
  }

  /** Where the flight is: the middle of the rocket, and in orbit the place where it was when the engine stopped. */
  get centre() {
    this.root.updateMatrixWorld();
    return this.root.localToWorld(new THREE.Vector3(0, 8 + this.behind, 0));
  }

  /** The name, from top to bottom, on all four sides. `room`: how much of the hull it may cover. */
  name(text: string, room = Infinity) {
    for (const m of this.names) {
      m.removeFromParent();
      m.geometry.dispose();
      (m.material as THREE.MeshBasicMaterial).map?.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.names = [];
    const letters = [...text.toUpperCase()];
    if (!letters.length) return;
    const c = document.createElement("canvas");
    c.width = 128;
    c.height = letters.length * 118;
    const g = c.getContext("2d")!;
    g.font = "900 112px ui-monospace, Consolas, monospace";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.lineWidth = 10;
    g.strokeStyle = "#f4f6f8";
    g.fillStyle = "#12253f";
    letters.forEach((l, i) => {
      g.strokeText(l, 64, 62 + i * 118);
      g.fillText(l, 64, 62 + i * 118);
    });
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const h = Math.min(room, letters.length * 0.72);
    for (let i = 0; i < 4; i++) {
      const arc = 0.72 * Math.min(1, (h / letters.length / 0.72) * 1.3);
      const mesh = new THREE.Mesh(
        new THREE.CylinderGeometry(1.11, 1.11, h, 12, 1, true, (i * Math.PI) / 2 - arc / 2, arc),
        new THREE.MeshBasicMaterial({ map, transparent: true }),
      );
      mesh.position.y = 8.95 - h / 2 - 0.2;
      this.root.add(mesh);
      this.names.push(mesh);
    }
  }

  /** Parts sliding into place. True while something still moves. */
  step(dt: number, clock: number): boolean {
    let busy = false;
    this.ghostLine.opacity = 0.8 + Math.sin(clock * 2) * 0.2;
    for (const p of this.pieces.values()) {
      if (!p.on || p.k >= 1) continue;
      p.k = Math.min(1, p.k + dt / 1.8);
      this.pose(p);
      busy = true;
    }
    return busy;
  }

  /** The flight, t seconds after ignition. Returns the number of the stage that has just come loose, or 0. */
  fly(t: number): number {
    const dt = Math.max(0, Math.min(0.1, t - this.last));
    this.last = t;
    this.pieces.get("fuel")!.real.visible = false; // inside the hull
    const up = Math.max(0, t - IGNITION);
    const rise = heightAt(up);
    const shake = t < IGNITION + 1 ? 0.03 : 0.01;
    this.root.position.y = this.base + rise;
    this.behind = 0;
    this.root.position.x += (Math.random() - 0.5) * shake - (this.root.position.x - this.home.x) * 0.2;
    // Leans over towards the horizon, like every rocket on its way to orbit.
    const lean = Math.max(0, Math.min(1, (up - 7) / (CLIMB - 9)));
    this.root.rotation.z = -1.35 * lean * lean * (3 - 2 * lean);
    this.root.rotation.y = up * 0.015;
    const { dropped } = flightAt(t, this.stages);
    let loose = 0;
    if (dropped > this.away.length) {
      const g = this.sections[this.away.length];
      this.away.push({ g, t: 0, spin: this.away.length % 2 ? 0.35 : -0.35 });
      loose = this.away.length;
    }
    for (const a of this.away) {
      a.t += dt;
      a.g.position.y = -1.4 * a.t - 2.6 * a.t * a.t;
      a.g.position.x = a.spin * a.t * 0.8;
      a.g.rotation.z = a.spin * a.t * 0.22;
      a.g.visible = a.t < 6;
    }
    const burning = up < CLIMB;
    this.flame.visible = t > 0.3 && burning;
    const power = Math.min(1, t / IGNITION) * (loose || this.away.at(-1)?.t! < 0.5 ? 0.15 : 1);
    this.flame.position.y = this.away.length ? HULL[0] + ((HULL[1] - HULL[0]) / this.stages) * this.away.length - 0.7 : 0;
    const thin = 1 + 0.9 * (up / CLIMB); // less air, wider flame
    this.burn.value = t;
    this.flame.scale.set(thin, power * (0.96 + 0.05 * Math.sin(t * 47) + Math.random() * 0.05), thin);
    this.fire.position.y = this.flame.position.y - 1.5;
    this.fire.intensity = burning ? 150 * power * (0.8 + Math.random() * 0.4) : 0;
    this.smoke.forEach((s, i) => {
      const age = (t - 0.4 - i * 0.05) * 0.8;
      s.visible = age > 0 && age < 11;
      if (!s.visible) return;
      const a = i * 2.4;
      const out = 1.2 + age * (0.8 + (i % 5) * 0.3);
      const high = this.base - 0.6 + age * (1 + (i % 4) * 0.55);
      const wide = high > 13 ? 1 + (high - 13) * 0.35 : 1; // it spreads once it is out of the silo
      s.position.set(this.home.x + Math.cos(a) * out * wide, Math.min(high, 17), this.home.z + Math.sin(a) * out * wide);
      s.scale.setScalar((2.2 + age * 1.7) * Math.min(2, wide));
      const m = s.material as THREE.SpriteMaterial;
      m.rotation = a + age * 0.12;
      m.opacity = Math.max(0, 0.42 * Math.min(1, age * 2) - age * 0.039);
      m.color.setRGB(0.78 + Math.max(0, 0.7 - age * 0.3), 0.7 + Math.max(0, 0.25 - age * 0.12), 0.64); // lit by the fire at first
    });
    return loose;
  }

  /** In orbit, t seconds after the engine stopped: the nose opens, the satellite comes out, and the rocket backs away from it. */
  release(t: number) {
    if (t <= 0) return "";
    // Slowly at first, then at a steady 6 metres a second: by the time the wings open it is far behind.
    const back = Math.max(0, t - RETREAT);
    const far = back < 5 ? 0.6 * back * back : 15 + 6 * (back - 5);
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(this.root.quaternion);
    this.root.position.addScaledVector(axis, this.behind - far);
    this.behind = far;
    this.satellite.root.position.y = far; // it stays where it was let go
    this.puffs.forEach((p, i) => {
      const age = (back * 1.7 + i / this.puffs.length) % 1;
      p.visible = back > 0 && back < 4.5;
      const a = (i % 4) * (Math.PI / 2) + 0.7;
      p.position.set(Math.cos(a) * (1.1 + age * 0.5), 9.2 + age * 2.2, Math.sin(a) * (1.1 + age * 0.5));
      p.scale.setScalar(0.25 + age * 1.1);
      (p.material as THREE.SpriteMaterial).opacity = 0.5 * (1 - age);
    });
    this.pieces.get("nose")!.real.children[0].visible = false; // two halves take the cone's place
    for (const m of this.pieces.get("antenna")!.real.children.slice(0, 2)) m.visible = false;
    return this.satellite.step(t);
  }

  private get home() {
    return (this.spot ??= { x: this.root.position.x, z: this.root.position.z });
  }
  private spot?: { x: number; z: number };
}

/** The shape of the fire below an engine: narrow at the nozzle, then wider, and a long tail. */
function plume(r: number, h: number) {
  const n = 18;
  return new THREE.LatheGeometry(Array.from({ length: n + 1 }, (_, i) => {
    const k = i / n;
    return new THREE.Vector2(Math.max(0.02, r * (0.62 + 1.5 * k * (1 - k) - 0.55 * k * k)), 0.1 - h * k);
  }), 28);
}

/** Fire: bright where one looks through a lot of it, soft at the sides, streaming downwards and fading into nothing at its end. */
function burning(time: { value: number }, edge: number, core: number, soft: number, power: number) {
  return new THREE.ShaderMaterial({
    uniforms: { time, edge: { value: new THREE.Color(edge) }, core: { value: new THREE.Color(core) }, soft: { value: soft }, power: { value: power } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: "varying vec2 at; varying vec3 n, v; void main() { at = uv; n = normalMatrix * normal; vec4 p = modelViewMatrix * vec4(position, 1.0); v = -p.xyz; gl_Position = projectionMatrix * p; }",
    fragmentShader: /* glsl */ `
      uniform float time, soft, power; uniform vec3 edge, core; varying vec2 at; varying vec3 n, v;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float noise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float a = at.x * 6.2832, along = at.y;
        float streaks = noise(vec2(cos(a) * 4.0 + 9.0, sin(a) * 4.0 + along * 7.0 - time * 16.0)) * 0.6 + noise(vec2(cos(a) * 9.0 + 30.0, sin(a) * 9.0 + along * 11.0 - time * 27.0)) * 0.4;
        float thick = pow(abs(dot(normalize(n), normalize(v))), soft);
        float tail = pow(1.0 - along, 1.5) * smoothstep(0.0, 0.03, along);
        float light = thick * tail * mix(1.0, 0.35 + 1.3 * streaks, min(1.0, 0.25 + along * 1.3));
        gl_FragColor = vec4(mix(edge, core, clamp(light * 1.5 - along * 0.4, 0.0, 1.0)) * light * power, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function clockFace() {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 212;
  const g = c.getContext("2d")!;
  g.fillStyle = "#07110d";
  g.fillRect(0, 0, 512, 212);
  g.fillStyle = "#3ddc8f";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "700 74px ui-monospace, Consolas, monospace";
  g.fillText("T-MINUS", 256, 72);
  g.font = "700 48px ui-monospace, Consolas, monospace";
  g.fillText("CLOCK SET", 256, 150);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
