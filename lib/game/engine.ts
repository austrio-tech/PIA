// The 3D game itself: draws a level, moves the agent, and runs the guards and cameras. It knows nothing about Python
// or React: PlayMission.tsx tells it which doors to open, and listens to its events.

import * as THREE from "three";
import { CELL, type Dir, type Level, type Spot } from "./levels.ts";
import { cellOf, CRATE_HEIGHT, mid, standAt, STEP, World } from "./world.ts";
import { makeGuard, type Person } from "./people.ts";
import { FLIGHT, Rocket } from "./rocket.ts";
import { Sound } from "./sound.ts";
import * as paint from "./textures.ts";

export type GameEvent =
  | { type: "near"; lock: number | null } // the terminal within reach (0 = the final one), or null
  | { type: "use"; lock: number }
  | { type: "alarm"; level: number } // 0..1, how close they are to spotting the agent
  | { type: "caught" }
  | { type: "way"; angle: number; metres: number } // where the next terminal is, seen from the agent
  | { type: "unlocked" } // the mouse was let go (Esc)
  | { type: "crouch"; on: boolean };

type Seeker = { alarm: number; eye: THREE.Vector3; yaw: number; range: number; half: number; seesNow: boolean };
type GuardState = Seeker & {
  who: Person; fan: THREE.Mesh; path: Spot[]; loop: Spot[]; step: number; x: number; z: number; speed: number; phase: number;
  amount: number; mode: "round" | "look" | "search" | "wait" | "leave"; wait: number; way: Spot[]; leavesAfter?: number; leavesTo?: Spot; gone: boolean;
};
type CameraState = Seeker & { base: number; sweep: number; t: number; mount: THREE.Group; light: THREE.Mesh; fan: THREE.Mesh; offAfter?: number; off: boolean };

const WALL = 3.2;
const EYE = 1.62;
const EYE_LOW = 0.92;
const RADIUS = 0.32;
const FACE_YAW: Record<Dir, number> = { n: 0, w: Math.PI / 2, s: Math.PI, e: -Math.PI / 2 };
const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Game {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(72, 1, 0.06, 80);
  private world: World;
  private raf = 0;
  private last = 0;
  private running = false;
  private keys = new Set<string>();
  private x = 0;
  private z = 0;
  private yaw = 0;
  private pitch = 0;
  private eye = EYE;
  private crouch = false;
  private stride = 0;
  private near: number | null = null;
  private alarm = 0;
  private clock = 0;
  private solved: number;
  private guards: GuardState[] = [];
  private cams: CameraState[] = [];
  private doors = new Map<number, { move(k: number): void; k: number; open: boolean }>();
  private desks = new Map<number, { set(done: boolean): void; beam: THREE.Mesh }>();
  private lamps: { p: THREE.Vector3; color: THREE.Color; id: number }[] = [];
  private pool: THREE.PointLight[] = [];
  private torches: THREE.SpotLight[] = [];
  private wires: { set(k: number): void; k: number } | null = null;
  private screen!: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; mat: THREE.MeshBasicMaterial };
  private rocket: Rocket | null = null;
  private flight: { t: number; done: () => void } | null = null;
  private show = 0; // 0 walking, 1 watching the big screen
  private watching = false;
  private watchFrom = new THREE.Vector3();
  private watchFromQ = new THREE.Quaternion();
  private low: boolean;
  private frames = 0;
  private slow = 0;
  private cleanups: (() => void)[] = [];
  private wayAt = 0;
  sound = new Sound();

  constructor(
    private canvas: HTMLCanvasElement,
    private level: Level,
    opened: number,
    private emit: (e: GameEvent) => void,
    opts: { low?: boolean } = {},
  ) {
    this.low = !!opts.low;
    this.solved = opened;
    this.world = new World(level, opened);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: !this.low, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = !this.low;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x05070a);
    this.scene.fog = new THREE.Fog(0x05070a, 14, 42);
    this.scene.add(new THREE.HemisphereLight(0xa9c0dc, 0x7d7a78, 1.5));
    this.camera.rotation.order = "YXZ";
    this.build();
    this.toCheckpoint();
    this.listen();
    this.resize();
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------- building the place

  private put(g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.scene) {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private build() {
    const { map } = this.level;
    const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
    const mats = {
      wall: std({ map: paint.wall(this.level.look?.wall, this.level.look?.panel, this.level.look?.stripe) }),
      floor: std({ map: paint.floor(), roughness: 0.55, metalness: 0.15 }),
      ceiling: std({ map: paint.ceiling(), roughness: 1 }),
      crate: std({ map: paint.crate() }),
      metal: std({ map: paint.metal(), roughness: 0.45, metalness: 0.5 }),
      dark: std({ color: 0x1a2028, roughness: 0.5, metalness: 0.4 }),
      pillar: std({ color: 0x59646f }),
    };
    const [w, h] = [map[0].length * CELL, map.length * CELL];
    for (const [mat, y, rot] of [[mats.floor, 0, -1], [mats.ceiling, WALL, 1]] as const) {
      if (this.level.rocket) {
        const flat = new THREE.Matrix4().makeRotationX((rot * Math.PI) / 2);
        const tiles = map.flatMap((row, z) => [...row].flatMap((c, x) => (c === "o" ? [] : [flat.clone().setPosition(mid(x), y, mid(z))])));
        const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(CELL, CELL), mat, tiles.length);
        tiles.forEach((t, i) => m.setMatrixAt(i, t));
        m.receiveShadow = true;
        this.scene.add(m);
        continue;
      }
      const m = this.put(new THREE.PlaneGeometry(w, h), mat, w / 2, y, h / 2);
      m.rotation.x = (rot * Math.PI) / 2;
      m.receiveShadow = true;
      mat.map!.repeat.set(w / CELL, h / CELL);
    }
    // Walls: only the sides somebody can see, all in one drawing call.
    const faces: THREE.Matrix4[] = [];
    const crates: THREE.Matrix4[] = [];
    const open = (x: number, z: number) => map[z]?.[x] !== undefined && map[z][x] !== "#";
    map.forEach((row, z) =>
      [...row].forEach((c, x) => {
        if (c === "#")
          for (const d of Object.keys(STEP) as Dir[]) {
            const [dx, dz] = STEP[d];
            if (!open(x + dx, z + dz)) continue;
            const m = new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz));
            faces.push(m.setPosition(mid(x) + dx * (CELL / 2), WALL / 2, mid(z) + dz * (CELL / 2)));
          }
        else if (c === "p") {
          const p = this.put(new THREE.CylinderGeometry(0.62, 0.62, WALL, 28), mats.pillar, mid(x), WALL / 2, mid(z));
          p.castShadow = p.receiveShadow = true;
          for (const y of [0.12, WALL - 0.12]) this.put(new THREE.CylinderGeometry(0.74, 0.74, 0.24, 28), mats.dark, mid(x), y, mid(z));
        } else if (c === "c") crates.push(new THREE.Matrix4().makeRotationY(((x * 7 + z * 3) % 5) * 0.04 - 0.08).setPosition(mid(x), CRATE_HEIGHT / 2, mid(z)));
      }),
    );
    const many = (g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Matrix4[], cast: boolean) => {
      const mesh = new THREE.InstancedMesh(g, m, at.length);
      at.forEach((a, i) => mesh.setMatrixAt(i, a));
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    many(new THREE.PlaneGeometry(CELL, WALL), mats.wall, faces, false);
    many(new THREE.BoxGeometry(CELL * 0.86, CRATE_HEIGHT, CELL * 0.86), mats.crate, crates, true);

    if (this.level.rocket) this.silo(mats);

    // Lamps: a glowing panel each. The nearest few get a real light (see light()).
    const panel = new THREE.BoxGeometry(1.5, 0.06, 0.34);
    this.level.lamps.forEach((l, id) => {
      const color = new THREE.Color(l.color ?? 0xcfe3ff);
      this.put(new THREE.BoxGeometry(1.62, 0.1, 0.46), mats.dark, mid(l.x), WALL - 0.05, mid(l.z));
      this.put(panel, new THREE.MeshBasicMaterial({ color }), mid(l.x), WALL - 0.11, mid(l.z));
      this.lamps.push({ p: new THREE.Vector3(mid(l.x), WALL - 0.35, mid(l.z)), color, id });
    });
    for (let i = 0; i < (this.low ? 3 : this.level.rocket ? 4 : 6); i++) {
      const l = new THREE.PointLight(0xffffff, 0, 13, 1.7);
      this.pool.push(l);
      this.scene.add(l);
    }
    for (let i = 0; i < (this.low ? 1 : 2); i++) {
      const s = new THREE.SpotLight(0xfff0cc, 0, 14, 0.5, 0.55, 1.3);
      s.castShadow = !this.low;
      s.shadow.mapSize.set(1024, 1024);
      s.shadow.camera.near = 0.2;
      s.shadow.bias = -0.002;
      this.torches.push(s);
      this.scene.add(s, s.target);
    }

    for (const [n, kind] of Object.entries(this.level.doors)) this.door(Number(n), kind, mats);
    for (const t of [...this.level.terminals, this.level.final]) this.desk(t, mats);
    this.bigScreen(mats.dark);
    if (this.level.wires) this.cables(this.level.wires, mats.dark);
    this.level.guards.forEach((g, i) => this.guard(g, i));
    this.level.cameras.forEach((c) => this.watcher(c, mats.dark));
  }

  /** The open shaft in the middle: glass and a rail around it, walls below and above, stars on top, the rocket inside. */
  private silo(mats: Record<string, THREE.MeshStandardMaterial>) {
    const { map } = this.level;
    const [low, high] = [-6, 13];
    const cells = map.flatMap((row, z) => [...row].flatMap((c, x) => (c === "o" ? [{ x, z }] : [])));
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ee, transparent: true, opacity: 0.1, roughness: 0.1, metalness: 0.4, side: THREE.DoubleSide, depthWrite: false });
    const steel = new THREE.MeshStandardMaterial({ color: 0x59626b, roughness: 0.7, metalness: 0.3, side: THREE.DoubleSide });
    const edge = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0.4 });
    const rail = edge(0xd9622b);
    const sides: THREE.Matrix4[] = [];
    for (const { x, z } of cells)
      for (const d of Object.keys(STEP) as Dir[]) {
        const [dx, dz] = STEP[d];
        if (map[z + dz]?.[x + dx] === "o") continue;
        sides.push(new THREE.Matrix4().makeRotationY(Math.atan2(dx, dz)).setPosition(mid(x) + (dx * CELL) / 2, 0, mid(z) + (dz * CELL) / 2));
      }
    // The same few pieces along every side: one drawing call per piece, not per side.
    const all = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      g.translate(x, y, z);
      const mesh = new THREE.InstancedMesh(g, m, sides.length);
      sides.forEach((a, k) => mesh.setMatrixAt(k, a));
      this.scene.add(mesh);
    };
    all(new THREE.PlaneGeometry(CELL, WALL), glass, 0, WALL / 2, 0);
    all(new THREE.PlaneGeometry(CELL, -low), steel, 0, low / 2, 0);
    all(new THREE.PlaneGeometry(CELL, high - WALL), steel, 0, (high + WALL) / 2, 0);
    all(new THREE.BoxGeometry(CELL, 0.08, 0.1), rail, 0, 1, 0.02);
    all(new THREE.BoxGeometry(CELL, 0.14, 0.16), mats.dark, 0, 0.07, 0);
    all(new THREE.BoxGeometry(CELL, 0.14, 0.16), mats.dark, 0, WALL - 0.07, 0);
    all(new THREE.BoxGeometry(0.07, WALL, 0.1), mats.dark, CELL / 2, WALL / 2, 0);
    all(new THREE.BoxGeometry(CELL, 0.08, 0.05), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), 0, WALL + 1.6, -0.04);
    const [cx, cz] = [cells.reduce((n, c) => n + mid(c.x), 0) / cells.length, cells.reduce((n, c) => n + mid(c.z), 0) / cells.length];
    const floor = this.put(new THREE.PlaneGeometry(CELL * 8, CELL * 8), steel, cx, low, cz);
    floor.rotation.x = -Math.PI / 2;
    const stars: number[] = [];
    for (let i = 0; i < 260; i++) stars.push(cx + (Math.random() - 0.5) * 70, 45 + Math.random() * 12, cz + (Math.random() - 0.5) * 70);
    const sky = new THREE.BufferGeometry();
    sky.setAttribute("position", new THREE.Float32BufferAttribute(stars, 3));
    this.scene.add(new THREE.Points(sky, new THREE.PointsMaterial({ color: 0xdfe9ff, size: 0.28, fog: false })));
    for (const [x, y, z] of [[-3.5, 4, 3]]) {
      const l = new THREE.PointLight(0xffe2bd, 120, 24, 1.5);
      l.position.set(cx + x, y, cz + z);
      this.scene.add(l);
    }
    const parts = Object.entries(this.level.rocket!).filter(([n]) => Number(n) <= this.solved).map(([, p]) => p);
    this.rocket = new Rocket(cx, -5.4, cz, this.scene, parts);
  }

  private door(n: number, kind: string, mats: Record<string, THREE.MeshStandardMaterial>) {
    const z = this.level.map.findIndex((r) => r.includes(String(n)));
    const x = this.level.map[z].indexOf(String(n));
    const g = new THREE.Group();
    g.position.set(mid(x), 0, mid(z));
    // The way through runs along the group's z.
    if (this.level.map[z][x - 1] !== "#") g.rotation.y = Math.PI / 2;
    this.scene.add(g);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
    for (const s of [-1, 1]) {
      const label = paint.sign([{ text: kind === "vault" ? "THE VAULT" : `DOOR ${n}`, color: "#f2b33d", size: 84 }], 512, 160, "#0b0f14");
      const plate = this.put(new THREE.PlaneGeometry(0.95, 0.3), new THREE.MeshBasicMaterial({ map: label }), 0, 2.86, s * (CELL / 2 + 0.02), g);
      if (s < 0) plate.rotation.y = Math.PI;
      this.put(new THREE.BoxGeometry(CELL, WALL - 2.55, 0.12), mats.dark, 0, (WALL + 2.55) / 2, s * (CELL / 2 - 0.08), g);
      this.put(new THREE.BoxGeometry(0.5, 0.06, 0.05), lampMat, 0, 2.6, s * (CELL / 2 + 0.01), g);
      for (const e of [-1, 1]) this.put(new THREE.BoxGeometry(0.14, 2.55, CELL), mats.dark, e * (CELL / 2 - 0.07), 1.275, 0, g);
    }
    let move: (k: number) => void;
    if (kind === "laser") {
      const beam = new THREE.MeshBasicMaterial({ color: 0xff2a3c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const halo = beam.clone();
      halo.opacity = 0.22;
      const bars: THREE.Mesh[] = [];
      for (let i = 0; i < 9; i++)
        for (const [m, r] of [[beam, 0.012], [halo, 0.05]] as const) {
          const b = this.put(new THREE.CylinderGeometry(r, r, CELL, 8), m, 0, 0.2 + i * 0.28, ((i % 3) - 1) * 0.35, g);
          b.rotation.z = Math.PI / 2;
          bars.push(b);
        }
      move = (k) => {
        beam.opacity = (1 - k) * (0.8 + Math.random() * 0.2);
        halo.opacity = (1 - k) * 0.22;
        for (const b of bars) b.visible = k < 1;
      };
    } else if (kind === "vault") {
      const slab = new THREE.Group();
      g.add(slab);
      const steel = new THREE.MeshStandardMaterial({ color: 0x9aa6b3, roughness: 0.32, metalness: 0.8 });
      const gold = new THREE.MeshStandardMaterial({ color: 0xd9a63c, roughness: 0.3, metalness: 0.85 });
      const round = (r: number, d: number, m: THREE.Material, zz: number) => {
        const c = this.put(new THREE.CylinderGeometry(r, r, d, 48), m, 0, 1.28, zz, slab);
        c.rotation.x = Math.PI / 2;
        c.castShadow = true;
      };
      this.put(new THREE.BoxGeometry(CELL - 0.28, 2.55, 0.3), steel, 0, 1.275, 0, slab);
      for (const s of [-1, 1]) {
        round(0.82, 0.12, mats.dark, s * 0.18);
        round(0.7, 0.14, steel, s * 0.21);
        const face = new THREE.Group();
        face.position.set(0, 1.28, s * 0.34);
        slab.add(face);
        this.put(new THREE.TorusGeometry(0.36, 0.035, 12, 40), gold, 0, 0, 0, face);
        for (let i = 0; i < 3; i++) this.put(new THREE.BoxGeometry(0.72, 0.045, 0.045), gold, 0, 0, 0, face).rotation.z = (i * Math.PI) / 3;
        face.name = "wheel";
      }
      move = (k) => {
        slab.children.filter((c) => c.name === "wheel").forEach((c) => (c.rotation.z = Math.min(1, k * 2.5) * Math.PI * 2));
        slab.position.x = Math.max(0, (k - 0.4) / 0.6) * (CELL - 0.16);
      };
    } else if (kind === "blast") {
      const w = (CELL - 0.28) / 2;
      const halves = [-1, 1].map((s) => {
        const half = new THREE.Group();
        g.add(half);
        this.put(new THREE.BoxGeometry(w, 2.55, 0.34), mats.metal, (s * w) / 2, 1.275, 0, half).castShadow = true;
        for (const y of [0.7, 1.3, 1.9]) this.put(new THREE.BoxGeometry(w * 0.8, 0.12, 0.42), mats.dark, (s * w) / 2, y, 0, half);
        return half;
      });
      // Each half slides into the wall beside it, and is gone once it is in there.
      move = (k) => halves.forEach((h, i) => {
        h.position.x = (i ? 1 : -1) * k * w;
        h.visible = k < 0.99;
      });
    } else {
      const slab = this.put(new THREE.BoxGeometry(CELL - 0.28, 2.55, 0.16), mats.metal, 0, 1.275, 0, g);
      slab.castShadow = true;
      move = (k) => {
        slab.position.y = 1.275 + k * 2.5;
        slab.visible = k < 0.99;
      };
    }
    const open = this.world.open.has(n);
    const d = {
      k: open ? 1 : 0,
      open,
      move: (k: number) => {
        move(k);
        lampMat.color.set(k > 0 ? 0x3ddc8f : 0xff3b3b);
      },
    };
    d.move(d.k);
    this.doors.set(n, d);
  }

  private desk(t: Spot & { lock: number; face: Dir }, mats: Record<string, THREE.MeshStandardMaterial>) {
    const g = new THREE.Group();
    g.position.set(mid(t.x), 0, mid(t.z));
    g.rotation.y = FACE_YAW[t.face] + Math.PI; // the group's +z is where the agent stands
    this.scene.add(g);
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = mats.dark) => {
      const b = this.put(new THREE.BoxGeometry(w, h, d), m, x, y, z, g);
      b.castShadow = true;
      return b;
    };
    box(1.3, 0.07, 0.75, 0, 0.92, 0.1, mats.metal);
    box(0.5, 0.9, 0.5, -0.32, 0.45, 0);
    box(0.08, 0.9, 0.6, 0.55, 0.45, 0.05);
    box(0.08, 0.3, 0.08, 0, 1.08, -0.1);
    const monitor = new THREE.Group();
    monitor.position.set(0, 1.42, -0.06);
    monitor.rotation.x = -0.1;
    g.add(monitor);
    this.put(new THREE.BoxGeometry(1.06, 0.64, 0.06), mats.dark, 0, 0, 0, monitor);
    box(0.62, 0.025, 0.2, 0, 0.968, 0.3); // keyboard
    for (let r = 0; r < 3; r++) box(0.56, 0.012, 0.035, 0, 0.985, 0.24 + r * 0.055, mats.pillar);
    const name = t.lock ? `${this.level.signs.lock} ${t.lock}` : this.level.signs.console;
    const face = (done: boolean) =>
      paint.sign([{ text: name, color: done ? "#3ddc8f" : "#f2b33d", size: 74 }, { text: done ? this.level.signs.done : "python main.py", color: done ? "#3ddc8f" : "#9fb0c2", size: 38 }], 512, 300);
    const mat = new THREE.MeshBasicMaterial({ map: face(false) });
    this.put(new THREE.PlaneGeometry(0.98, 0.56), mat, 0, 0, 0.032, monitor);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: paint.glow(), color: 0xf2b33d, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(2.4, 1.8, 1);
    halo.position.set(0, 1.42, 0.12);
    g.add(halo);
    const beam = this.put(
      new THREE.CylinderGeometry(0.3, 0.42, WALL, 24, 1, true),
      new THREE.MeshBasicMaterial({ color: 0xf2b33d, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
      0, WALL / 2, 0, g,
    );
    const set = (done: boolean) => {
      mat.map?.dispose();
      mat.map = face(done);
      halo.material.color.set(done ? 0x3ddc8f : 0xf2b33d);
    };
    if (t.lock && t.lock <= this.solved) set(true);
    this.desks.set(t.lock, { set, beam });
  }

  private bigScreen(frame: THREE.Material) {
    const s = this.level.screen;
    const [dx, dz] = STEP[s.face];
    const canvas = document.createElement("canvas");
    canvas.width = 1536;
    canvas.height = 1024;
    const g = canvas.getContext("2d")!;
    g.fillStyle = "#070b10";
    g.fillRect(0, 0, 1536, 1024);
    for (let i = 0; i < 26000; i++) {
      g.fillStyle = `rgba(160,190,220,${Math.random() * 0.35})`;
      g.fillRect(Math.random() * 1536, Math.random() * 1024, 5, 3);
    }
    const texture = paint.toTexture(canvas);
    const mat = new THREE.MeshBasicMaterial({ map: texture });
    const height = Math.min(s.height, WALL - 0.2);
    const width = height * 1.5;
    const mesh = this.put(new THREE.PlaneGeometry(width, height), mat, mid(s.x) - dx * (CELL / 2 - 0.12), WALL / 2, mid(s.z) - dz * (CELL / 2 - 0.12));
    mesh.rotation.y = Math.atan2(dx, dz);
    const back = this.put(new THREE.BoxGeometry(width + 0.2, height + 0.14, 0.1), frame, mesh.position.x - dx * 0.055, WALL / 2, mesh.position.z - dz * 0.055);
    back.rotation.y = mesh.rotation.y;
    this.screen = { mesh, canvas, texture, mat };
  }

  private cables(w: NonNullable<Level["wires"]>, dark: THREE.Material) {
    const [dx, dz] = STEP[w.face];
    const g = new THREE.Group();
    g.position.set(mid(w.x) - dx * (CELL / 2 - 0.04), 1.75, mid(w.z) - dz * (CELL / 2 - 0.04));
    g.rotation.y = Math.atan2(dx, dz);
    this.scene.add(g);
    this.put(new THREE.BoxGeometry(2.6, 1.5, 0.05), dark, 0, 0, 0, g);
    const colors = [0xff4646, 0x3f8cff];
    const tubes = colors.map((color) => this.put(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55 }), 0, 0, 0.09, g));
    colors.forEach((c, i) => [-1, 1].forEach((s) => this.put(new THREE.BoxGeometry(0.16, 0.24, 0.12), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.25 }), s * 1.1, 0.4 - i * 0.8, 0.07, g)));
    const set = (k: number) =>
      tubes.forEach((t, i) => {
        const y = 0.4 - i * 0.8;
        const end = -y + 2 * y * k; // crossed at first: each cable ends in the other's socket
        const c = new THREE.CatmullRomCurve3([new THREE.Vector3(-1.1, y, 0), new THREE.Vector3(-0.55, y, 0.02), new THREE.Vector3(0, (y + end) / 2, i ? 0.1 : 0), new THREE.Vector3(0.55, end, 0.02), new THREE.Vector3(1.1, end, 0)]);
        t.geometry.dispose();
        t.geometry = new THREE.TubeGeometry(c, 40, 0.04, 12);
      });
    this.wires = { set, k: this.solved >= w.lock ? 1 : 0 };
    set(this.wires.k);
  }

  private fan(range: number, half: number) {
    const m = new THREE.Mesh(
      new THREE.CircleGeometry(range, 28, Math.PI / 2 - half, half * 2),
      new THREE.MeshBasicMaterial({ color: 0xffe2a0, transparent: true, opacity: 0.07, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    m.rotation.order = "YXZ";
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.03;
    this.scene.add(m);
    return m;
  }

  private guard(g: Level["guards"][number], i: number) {
    const loop: Spot[] = [];
    g.path.forEach((p, k) => loop.push(...(this.world.route(p, g.path[(k + 1) % g.path.length]) ?? [])));
    const who = makeGuard(i, this.level.look?.uniforms);
    this.scene.add(who.root);
    const s: GuardState = {
      who, fan: this.fan(9, 0.55), path: g.path, loop, step: 0, x: 0, z: 0, speed: g.speed ?? 1.25, phase: i, amount: 0, mode: "round", wait: 0,
      way: [], leavesAfter: g.leavesAfter, leavesTo: g.leavesTo, gone: !!g.leavesAfter && this.solved >= g.leavesAfter,
      alarm: 0, eye: new THREE.Vector3(), yaw: 0, range: 11, half: 0.6, seesNow: false,
    };
    this.guards.push(s);
    this.resetGuard(s);
  }

  private resetGuard(g: GuardState) {
    g.x = mid(g.path[0].x);
    g.z = mid(g.path[0].z);
    g.step = 0;
    g.mode = "round";
    g.way = [];
    g.alarm = 0;
    g.yaw = Math.atan2(g.x - mid(g.loop[0].x), g.z - mid(g.loop[0].z));
    g.who.root.visible = g.fan.visible = !g.gone;
  }

  private watcher(c: Level["cameras"][number], dark: THREE.Material) {
    const mount = new THREE.Group();
    const at = new THREE.Vector3(mid(c.x) + Math.sin(c.yaw) * 0.7, 2.85, mid(c.z) + Math.cos(c.yaw) * 0.7); // into the corner behind it
    mount.position.copy(at);
    mount.rotation.order = "YXZ";
    this.put(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 10), dark, at.x, 3.05, at.z);
    const body = this.put(new THREE.BoxGeometry(0.18, 0.17, 0.4), new THREE.MeshStandardMaterial({ color: 0xc7ced6, roughness: 0.5 }), 0, 0, 0, mount);
    body.castShadow = false;
    this.put(new THREE.CylinderGeometry(0.065, 0.065, 0.09, 20), dark, 0, 0, -0.23, mount).rotation.x = Math.PI / 2;
    const light = this.put(new THREE.SphereGeometry(0.025, 12, 10), new THREE.MeshBasicMaterial({ color: 0xff3b3b }), 0.05, 0.1, -0.16, mount);
    this.scene.add(mount);
    this.cams.push({
      base: c.yaw, sweep: c.sweep, t: 0, mount, light, fan: this.fan(12, 0.38), offAfter: c.offAfter, off: !!c.offAfter && this.solved >= c.offAfter,
      alarm: 0, eye: at, yaw: c.yaw, range: 13, half: 0.4, seesNow: false,
    });
  }

  // ---------------------------------------------------------------- input

  private listen() {
    const on = <T extends Event>(target: EventTarget, name: string, f: (e: T) => void) => {
      target.addEventListener(name, f as EventListener);
      this.cleanups.push(() => target.removeEventListener(name, f as EventListener));
    };
    on<KeyboardEvent>(window, "keydown", (e) => {
      if (!this.running || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
      if (!e.repeat) {
        if (e.code === "KeyE" || e.code === "Enter") this.use();
        if (e.code === "KeyC") this.setCrouch(!this.crouch);
      }
      this.keys.add(e.code);
    });
    on<KeyboardEvent>(window, "keyup", (e) => this.keys.delete(e.code));
    on(window, "blur", () => this.keys.clear());
    on(window, "resize", () => this.resize());
    on<MouseEvent>(document, "mousemove", (e) => {
      if (!this.running || document.pointerLockElement !== this.canvas) return;
      this.yaw -= Math.max(-200, Math.min(200, e.movementX)) * 0.0021;
      this.pitch = Math.max(-1.3, Math.min(1.3, this.pitch - Math.max(-200, Math.min(200, e.movementY)) * 0.0021));
    });
    on(document, "pointerlockchange", () => {
      if (this.running && document.pointerLockElement !== this.canvas) this.emit({ type: "unlocked" });
    });
    on(this.canvas, "click", () => {
      if (this.running) this.grab();
    });
  }

  private grab() {
    // Without it (some browsers say no for a moment after Esc) the arrow keys still turn the agent.
    const p = this.canvas.requestPointerLock?.() as Promise<void> | undefined;
    p?.catch?.(() => {});
  }

  private setCrouch(on: boolean) {
    this.crouch = on;
    this.emit({ type: "crouch", on });
  }

  private use() {
    if (this.near === null) return;
    this.sound.use();
    this.emit({ type: "use", lock: this.near });
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.renderer.setPixelRatio(this.low ? Math.min(1, devicePixelRatio) * 0.85 : Math.min(devicePixelRatio, 1.75));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  // ---------------------------------------------------------------- what the page can ask for

  play() {
    if (this.running) return;
    this.running = true;
    this.sound.wake();
    this.grab();
    this.wake();
  }

  /** Time stops: while a terminal or the pause menu is open, nobody moves. */
  pause() {
    this.running = false;
    this.keys.clear();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** A lock was solved: its door opens and the building reacts. Drawn even while the game is paused. */
  solve(lock: number) {
    if (lock !== this.solved + 1) return;
    this.solved = lock;
    this.world.open.add(lock);
    const kind = this.level.doors[lock];
    if (kind === "laser") this.sound.laser();
    else if (kind === "vault") this.sound.vault();
    else this.sound.door();
    this.doors.get(lock)!.open = true;
    this.desks.get(lock)?.set(true);
    if (this.rocket) this.rocket.add(this.level.rocket![lock]);
    for (const g of this.guards)
      if (g.leavesAfter === lock) {
        g.mode = "leave";
        g.wait = 0;
        g.way = this.world.route({ x: cellOf(g.x), z: cellOf(g.z) }, g.leavesTo ?? g.path[0]) ?? [];
      }
    for (const c of this.cams) if (c.offAfter === lock) c.off = true;
    this.wake();
  }

  toCheckpoint() {
    const c = this.level.checkpoints[this.solved];
    this.x = mid(c.x);
    this.z = mid(c.z);
    this.yaw = c.yaw;
    this.pitch = 0;
    this.keys.clear();
    this.alarm = 0;
    if (this.crouch) this.setCrouch(false);
    this.guards.forEach((g) => this.resetGuard(g));
    this.cams.forEach((c) => (c.alarm = 0));
    this.emit({ type: "alarm", level: 0 });
    this.place();
  }

  /** Turns to the big screen, or back. */
  watch(on: boolean) {
    this.watching = on;
    if (on) {
      this.watchFrom.copy(this.camera.position);
      this.watchFromQ.copy(this.camera.quaternion);
    }
    this.wake();
  }

  nameRocket(text: string) {
    this.rocket?.name(text);
    this.wake();
  }

  /** Lift-off, watched from inside the silo. Ends when the rocket is out of sight, or at once where there is none. */
  launch(): Promise<void> {
    if (!this.rocket || this.flight) return Promise.resolve();
    this.sound.launch();
    return new Promise((done) => {
      this.flight = { t: 0, done };
      this.wake();
    });
  }

  skipLaunch() {
    if (this.flight) this.flight.t = FLIGHT;
    this.wake();
  }

  /** Draw on the big screen. */
  onScreen(draw: (ctx: CanvasRenderingContext2D) => void) {
    draw(this.screen.canvas.getContext("2d")!);
    this.screen.texture.needsUpdate = true;
    this.wake();
  }

  /** For tests and the level check: what the game believes right now. */
  peek() {
    return {
      x: this.x, z: this.z, yaw: this.yaw, cell: { x: cellOf(this.x), z: cellOf(this.z) }, solved: this.solved, near: this.near, alarm: this.alarm,
      running: this.running, low: this.low, crouch: this.crouch,
      guards: this.guards.map((g) => ({ x: g.x, z: g.z, mode: g.mode, gone: g.gone })), draws: this.renderer.info.render.calls, frames: this.frames,
    };
  }

  /** Only for tests: put the agent on a square. */
  put_(x: number, z: number, yaw: number) {
    this.x = mid(x);
    this.z = mid(z);
    this.yaw = yaw;
    this.place();
    this.wake();
  }

  dispose() {
    this.running = false;
    this.flight?.done();
    cancelAnimationFrame(this.raf);
    this.cleanups.forEach((f) => f());
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
    this.sound.close();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose?.();
      for (const mat of [m.material].flat()) {
        if (!mat) continue;
        (mat as THREE.MeshBasicMaterial).map?.dispose?.();
        mat.dispose?.();
      }
    });
    this.renderer.dispose();
  }

  // ---------------------------------------------------------------- every frame

  private wake() {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private frame = (now: number) => {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    const real = (now - this.last) / 1000;
    this.last = now;
    this.frames++;
    this.clock += dt;
    if (this.running) {
      this.tick(dt);
      this.compass(now);
      this.slow = real > 0.045 && real < 0.5 ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 90 && !this.low) this.goLow();
    }
    const busy = this.animate(dt);
    this.cull();
    this.light();
    this.renderer.render(this.scene, this.camera);
    if (this.running || busy) this.raf = requestAnimationFrame(this.frame);
  };

  /** One step of game time, without drawing. */
  private tick(dt: number) {
    this.walk(dt);
    this.guards.forEach((g) => this.patrol(g, dt));
    this.cams.forEach((c) => this.sweep(c, dt));
    this.judge();
  }

  /** A slow PC: drop the shadows and some sharpness instead of stuttering. */
  private goLow() {
    this.low = true;
    this.torches.forEach((t) => (t.castShadow = false));
    this.resize();
  }

  private walk(dt: number) {
    const k = (...c: string[]) => c.some((x) => this.keys.has(x));
    this.yaw += ((k("ArrowLeft", "KeyQ") ? 1 : 0) - (k("ArrowRight") ? 1 : 0)) * 2.1 * dt;
    let f = (k("KeyW", "ArrowUp") ? 1 : 0) - (k("KeyS", "ArrowDown") ? 1 : 0);
    let r = (k("KeyD") ? 1 : 0) - (k("KeyA") ? 1 : 0);
    const n = Math.hypot(f, r);
    const run = k("ShiftLeft", "ShiftRight") && !this.crouch;
    const speed = this.crouch ? 1.55 : run ? 4.6 : 2.9;
    if (n) {
      f /= n;
      r /= n;
      const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
      const [ox, oz] = [this.x, this.z];
      [this.x, this.z] = this.world.move(this.x, this.z, (-s * f + c * r) * speed * dt, (-c * f - s * r) * speed * dt, RADIUS);
      const went = Math.hypot(this.x - ox, this.z - oz);
      const before = Math.floor(this.stride / 0.85);
      this.stride += went;
      if (Math.floor(this.stride / 0.85) !== before) {
        this.sound.step(this.crouch ? 0.25 : run ? 1.2 : 0.6);
        if (run) this.hear(6.5);
      }
    }
    this.eye += ((this.crouch ? EYE_LOW : EYE) - this.eye) * Math.min(1, dt * 10);
    this.place();
    let near: number | null = null;
    for (const t of [...this.level.terminals, this.level.final]) {
      const s = standAt(t);
      const [dx, dz] = [mid(t.x) - this.x, mid(t.z) - this.z];
      const facing = Math.abs(turn(Math.atan2(-dx, -dz) - this.yaw)) < 1;
      if (Math.hypot(mid(s.x) - this.x, mid(s.z) - this.z) < 1.15 && facing) near = t.lock;
    }
    if (near !== this.near) {
      this.near = near;
      this.emit({ type: "near", lock: near });
    }
  }

  private place() {
    const bob = Math.sin((this.stride / 0.85) * Math.PI) * 0.028;
    this.camera.position.set(this.x, this.eye + bob, this.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Running feet: guards close by come to look. */
  private hear(metres: number) {
    for (const g of this.guards)
      if (!g.gone && g.mode !== "leave" && Math.hypot(g.x - this.x, g.z - this.z) < metres && this.search(g)) this.sound.notice();
  }

  private search(g: GuardState): boolean {
    const fresh = g.mode === "round" || g.mode === "wait";
    const way = this.world.route({ x: cellOf(g.x), z: cellOf(g.z) }, { x: cellOf(this.x), z: cellOf(this.z) });
    if (!way || way.length > 14) return false;
    g.mode = "search";
    g.way = way;
    return fresh;
  }

  private patrol(g: GuardState, dt: number) {
    if (g.gone) return;
    let to: Spot | undefined;
    if (g.mode === "round") to = g.loop[g.step];
    else if (g.mode === "search" || g.mode === "leave") to = g.way[0];
    let want = g.yaw;
    let moving = 0;
    if (g.mode === "leave" && !to) {
      // Off for lunch, and out of the building.
      g.wait += dt;
      if (g.wait > 0.8) {
        g.gone = true;
        g.who.root.visible = g.fan.visible = false;
      }
    } else if (g.mode === "look" || g.mode === "wait") {
      g.wait -= dt;
      want = g.mode === "look" ? Math.atan2(g.x - this.x, g.z - this.z) : g.yaw + Math.sin(this.clock * 2.2) * 1.2 * dt;
      if (g.wait <= 0) {
        if (g.mode === "look" && this.search(g)) return;
        g.mode = "round";
        const back = this.world.route({ x: cellOf(g.x), z: cellOf(g.z) }, g.loop[g.step]);
        if (back?.length) (g.mode = "search"), (g.way = back);
      }
    } else if (to) {
      const [dx, dz] = [mid(to.x) - g.x, mid(to.z) - g.z];
      const d = Math.hypot(dx, dz);
      if (d < 0.06) {
        if (g.mode === "round") g.step = (g.step + 1) % g.loop.length;
        else {
          g.way.shift();
          if (!g.way.length && g.mode === "search") {
            const home = g.loop[g.step];
            if (cellOf(g.x) === home.x && cellOf(g.z) === home.z) g.mode = "round";
            else (g.mode = "wait"), (g.wait = 2.2);
          }
        }
      } else {
        want = Math.atan2(-dx, -dz);
        const off = Math.abs(turn(want - g.yaw));
        const go = off > 1 ? 0 : g.speed * (g.mode === "round" ? 1 : 1.35) * (1 - off * 0.5);
        const s = Math.min(d, go * dt);
        g.x += (dx / d) * s;
        g.z += (dz / d) * s;
        moving = go;
      }
    }
    const diff = turn(want - g.yaw);
    g.yaw += Math.sign(diff) * Math.min(Math.abs(diff), dt * 3.2);
    g.amount += ((moving ? 1 : 0) - g.amount) * Math.min(1, dt * 8);
    g.phase += moving * dt * 4.4;
    g.who.walk(g.phase, g.amount);
    g.who.head.rotation.y = g.mode === "wait" ? Math.sin(this.clock * 1.8) * 0.6 : Math.sin(this.clock * 0.6 + g.phase * 0.05) * 0.2;
    g.who.root.position.set(g.x, 0, g.z);
    g.who.root.rotation.y = g.yaw;
    g.eye.set(g.x, 1.68, g.z);
    if (g.mode === "leave") g.alarm = 0;
    else {
      const was = g.alarm;
      this.look(g, dt);
      if (was < 0.35 && g.alarm >= 0.35 && (g.mode === "round" || g.mode === "wait")) {
        g.mode = "look";
        g.wait = 1.1;
        this.sound.notice();
      }
    }
    this.tint(g, g.fan);
    g.fan.position.set(g.x, 0.03, g.z);
    g.fan.rotation.y = g.yaw;
  }

  private sweep(c: CameraState, dt: number) {
    c.fan.visible = !c.off;
    (c.light.material as THREE.MeshBasicMaterial).color.set(c.off ? 0x222222 : c.alarm > 0.05 ? 0xffd23b : 0xff3b3b);
    if (c.off) return void (c.alarm = 0);
    if (!c.seesNow) c.t += dt;
    c.yaw = c.base + Math.sin(c.t * 0.55) * c.sweep;
    c.mount.rotation.set(-0.35, c.yaw, 0);
    this.look(c, dt);
    this.tint(c, c.fan);
    c.fan.position.set(c.eye.x, 0.03, c.eye.z);
    c.fan.rotation.y = c.yaw;
  }

  private tint(s: Seeker, fan: THREE.Mesh) {
    const m = fan.material as THREE.MeshBasicMaterial;
    m.color.setRGB(1, 0.88 - s.alarm * 0.75, 0.6 - s.alarm * 0.55);
    m.opacity = 0.13 + s.alarm * 0.25;
  }

  /** Does this guard or camera see the agent? Fills its alarm, faster up close and slower for a crouching agent. */
  private look(s: Seeker, dt: number) {
    const d = Math.hypot(this.x - s.eye.x, this.z - s.eye.z);
    const off = Math.abs(turn(Math.atan2(s.eye.x - this.x, s.eye.z - this.z) - s.yaw));
    const inView = d < s.range && (off < s.half || d < 1.1);
    s.seesNow = inView && !this.world.shelter(cellOf(this.x), cellOf(this.z)) && this.world.sees({ x: s.eye.x, y: s.eye.y, z: s.eye.z }, { x: this.x, y: this.eye, z: this.z });
    const near = 1 - d / s.range;
    const rate = (0.35 + 1.7 * near * near) * (this.crouch ? 0.6 : 1);
    s.alarm = Math.max(0, Math.min(1, s.alarm + (s.seesNow ? rate : -0.4) * dt));
  }

  private judge() {
    const now = Math.max(0, ...this.guards.filter((g) => !g.gone).map((g) => g.alarm), ...this.cams.map((c) => c.alarm));
    if (Math.abs(now - this.alarm) > 0.02 || (now === 0 && this.alarm !== 0)) this.emit({ type: "alarm", level: now });
    this.alarm = now;
    if (now >= 1) {
      this.sound.caught();
      this.pause();
      this.emit({ type: "caught" });
    }
  }

  private compass(now: number) {
    if (now - this.wayAt < 200) return;
    this.wayAt = now;
    const goal = this.level.terminals[this.solved] ?? this.level.final;
    const route = this.world.route({ x: cellOf(this.x), z: cellOf(this.z) }, standAt(goal));
    if (!route) return;
    const ahead = route[Math.min(2, route.length - 1)] ?? goal;
    const p = route.length ? ahead : goal;
    this.emit({
      type: "way",
      angle: turn(Math.atan2(this.x - mid(p.x), this.z - mid(p.z)) - this.yaw),
      metres: route.length * CELL,
    });
  }

  /** Doors, cables and the camera move to the big screen. Returns true while something still moves. */
  private animate(dt: number): boolean {
    let busy = this.rocket?.step(dt, this.clock) ?? false;
    for (const [n, d] of this.doors) {
      const laser = this.level.doors[n] === "laser";
      if (d.open && d.k < 1) {
        d.k = Math.min(1, d.k + dt / (this.level.doors[n] === "vault" ? 3 : 1.1));
        d.move(d.k);
        busy = true;
      } else if (laser && !d.open) d.move(0);
    }
    if (this.wires && this.solved >= this.level.wires!.lock && this.wires.k < 1) {
      this.wires.k = Math.min(1, this.wires.k + dt / 1.6);
      this.wires.set(this.wires.k);
      busy = true;
    }
    const goal = this.level.terminals[this.solved]?.lock ?? 0;
    for (const [lock, d] of this.desks) {
      d.beam.visible = lock === goal;
      (d.beam.material as THREE.MeshBasicMaterial).opacity = 0.08 + Math.sin(this.clock * 2.5) * 0.03;
    }
    if (this.watching || this.show > 0) {
      const to = this.watching ? 1 : 0;
      if (this.show !== to) {
        this.show = Math.max(0, Math.min(1, this.show + (to ? dt : -dt) / 1.4));
        busy = true;
      }
      const e = this.show * this.show * (3 - 2 * this.show);
      const { mesh } = this.screen;
      const size = (mesh.geometry as THREE.PlaneGeometry).parameters;
      const tan = Math.tan((this.camera.fov * Math.PI) / 360);
      const away = Math.max(size.height / 2 / tan, size.width / 2 / tan / this.camera.aspect) * 1.06;
      const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
      this.camera.position.lerpVectors(this.watchFrom, mesh.position.clone().addScaledVector(dir, away), e);
      this.camera.quaternion.slerpQuaternions(this.watchFromQ, mesh.quaternion, e);
    }
    if (this.flight && this.rocket) {
      const f = this.flight;
      f.t += dt;
      if (f.t >= FLIGHT) {
        this.rocket.gone();
        this.flight = null; // the camera goes back to the big screen, which it has never really left
        f.done();
      } else {
        this.rocket.fly(f.t);
        const r = this.rocket.root.position;
        this.camera.position.set(r.x - 5, -3.4, r.z + 3.4);
        this.camera.lookAt(r.x, Math.min(r.y + 3 + Math.min(3, f.t), 40), r.z);
      }
      return true;
    }
    return busy;
  }

  /** With a silo to draw as well, guards on the far side of the building are left out: each is some 45 pieces. */
  private cull() {
    if (this.level.rocket) for (const g of this.guards) g.who.root.visible = !g.gone && Math.hypot(g.x - this.x, g.z - this.z) < 26;
  }

  /** A few real lights, moved to the lamps and torches closest to the agent. */
  private light() {
    const near = [...this.lamps].sort((a, b) => a.p.distanceToSquared(this.camera.position) - b.p.distanceToSquared(this.camera.position));
    this.pool.forEach((l, i) => {
      const lamp = near[i];
      if (!lamp) return void (l.intensity = 0);
      l.position.copy(lamp.p);
      l.color.copy(lamp.color);
      const d = lamp.p.distanceTo(this.camera.position);
      l.intensity = 20 * Math.max(0, Math.min(1, (24 - d) / 8)); // fades in, so a light never pops on
    });
    const who = this.guards.filter((g) => !g.gone).sort((a, b) => Math.hypot(a.x - this.x, a.z - this.z) - Math.hypot(b.x - this.x, b.z - this.z));
    this.torches.forEach((t, i) => {
      const g = who[i];
      const d = g ? Math.hypot(g.x - this.x, g.z - this.z) : 99;
      t.intensity = g ? 34 * Math.max(0, Math.min(1, (22 - d) / 5)) : 0;
      if (!g) return;
      const [s, c] = [Math.sin(g.yaw), Math.cos(g.yaw)];
      t.position.set(g.x - s * 0.55 + c * 0.24, 1.25, g.z - c * 0.55 - s * 0.24);
      t.target.position.set(g.x - s * 6, 0.35, g.z - c * 6);
    });
  }
}
