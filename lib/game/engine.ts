// The 3D game itself: draws a level, moves the agent, and runs the guards and cameras. It knows nothing about Python
// or React: PlayMission.tsx tells it which doors to open, and listens to its events.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CELL, DIFFICULTY, type Difficulty, type Dir, type Level, type Spot, type Terminal } from "./levels.ts";
import { cellOf, CRATE_HEIGHT, mid, standAt, STEP, World } from "./world.ts";
import { CARD, drawCardBack } from "./card.ts";
import { contact, footShadow } from "./contact.ts";
import { dress } from "./dress.ts";
import { Finish, type Quality } from "./look.ts";
import { makePerson, type Person } from "./people.ts";
import { Rocket } from "./rocket.ts";
import type { Outside } from "./site.ts";
import { Sky } from "./sky.ts";
import { Wrist } from "./wrist.ts";
import { Sound } from "./sound.ts";
import * as paint from "./textures.ts";

export type GameEvent =
  | { type: "near"; lock: number | null; busy: "guard" | "camera" | null } // the terminal within reach (0 = the final one), or null. busy: who still has to be dealt with first
  | { type: "use"; lock: number }
  | { type: "can"; what: "guard" | "camera" | null } // within reach of E: a guard's back, or a camera to hack
  | { type: "sleep"; who: number }
  | { type: "hack"; cam: number }
  | { type: "alarm"; level: number } // 0..1, how close they are to spotting the agent
  | { type: "caught"; by: "guard" | "camera"; who: number }
  | { type: "room"; room: number } // the agent walked into another room
  | { type: "quality"; quality: Quality } // turned down by itself on a slow PC
  | { type: "cue"; name: string; n?: number } // a film (films.ts) has reached this point
  | { type: "flight"; t: number; cam: string }
  | { type: "way"; angle: number; metres: number } // where the next terminal is, seen from the agent
  | { type: "unlocked" } // the mouse was let go (Esc)
  | { type: "crouch"; on: boolean }
  | { type: "goggles"; on: boolean }; // night vision

type Seeker = { alarm: number; eye: THREE.Vector3; yaw: number; range: number; half: number; seesNow: boolean };
export type GuardState = Seeker & {
  who: Person; fan: THREE.Mesh; path: Spot[]; loop: Spot[]; step: number; x: number; z: number; speed: number; phase: number;
  amount: number; mode: "round" | "look" | "search" | "wait" | "asleep"; wait: number; way: Spot[]; leavesAfter?: number; gone: boolean;
  room: number; rest: number; // rest: seconds he still stands at this corner
};
export type CameraState = Seeker & { base: number; sweep: number; t: number; mount: THREE.Group; light: THREE.Mesh; fan: THREE.Mesh; room: number; off: boolean }; // off: hacked, it shows the guards a tape

export const WALL = 3.2;
export const EYE = 1.62;
const EYE_LOW = 0.92;
const RADIUS = 0.32;
const RAYS = 31, RINGS = 7; // points in the light on the floor, across and along
const AROUND = 28, ALONG = 6; // and in a torch beam
const FAN_START = 1.7;
const DARK = 0.07; // how much of the building's light is left when PIA has cut the power
const FACE_YAW: Record<Dir, number> = { n: 0, w: Math.PI / 2, s: Math.PI, e: -Math.PI / 2 };
const REACH = 1.45; // metres to a guard's back
export const turn = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
/** On duty, and not asleep. */
export const awake = (g: { gone: boolean; mode: string }) => !g.gone && g.mode !== "asleep";

export class Game {
  private renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(72, 1, 0.06, 80);
  world: World;
  private raf = 0;
  private last = 0;
  private running = false;
  private keys = new Set<string>();
  x = 0;
  z = 0;
  yaw = 0;
  pitch = 0;
  eye = EYE;
  private crouch = false;
  private stride = 0;
  private near: number | null = null;
  private busy: "guard" | "camera" | null = null;
  private can: { what: "guard" | "camera"; who: number } | null = null;
  private alarm = 0;
  clock = 0;
  solved: number;
  guards: GuardState[] = [];
  cams: CameraState[] = [];
  doors = new Map<number, { move(k: number): void; k: number; open: boolean }>();
  private desks = new Map<number, { set(done: boolean): void; beam: THREE.Mesh }>();
  private lamps: { p: THREE.Vector3; color: THREE.Color; id: number }[] = [];
  private pool: THREE.PointLight[] = [];
  private ambient!: THREE.HemisphereLight;
  private panes: { mesh: THREE.InstancedMesh; shiny: THREE.Material; plain: THREE.Material } | null = null;
  private torches: THREE.SpotLight[] = [];
  wires: { set(k: number): void; k: number } | null = null;
  screen!: { mesh: THREE.Mesh; canvas: HTMLCanvasElement; texture: THREE.CanvasTexture; mat: THREE.MeshBasicMaterial };
  rocket: Rocket | null = null;
  sky: Sky | null = null;
  stars: THREE.Points | null = null; // over the silo; sky.ts has better ones for the flight
  room: number; // where the agent is: caught there, back to that room's door
  culprit = 0;
  printer: { slot: THREE.Vector3; out: THREE.Vector3; lamp: THREE.MeshBasicMaterial } | null = null;
  card: THREE.Group | null = null; // the agent's card, wherever it is right now
  wrist!: Wrist; // the screen on the agent's arm
  agent!: Person; // seen only by security cameras
  taken = false;
  heard = false; // the page says so when the voice in an ending has finished
  dim = 1; // the building's lights, turned down for a moment in a film
  readonly still = matchMedia("(prefers-reduced-motion: reduce)").matches; // no shaking camera for whoever asked their system for less movement
  private held = 0; // the lock whose door, cables and rocket part wait until the agent looks at them
  cam = ""; // the launch camera the student picked, or "" for the director's choice
  finish: Finish;
  goggles = true; // the agent wears them down; N lifts them
  bare = false; // lifted for a moment, to look at something up close
  private lit = false; // the building's lights: off while the agent sneaks, on when somebody catches them and at the end
  private power = 0;
  private night: boolean | null = null;
  private infrared!: THREE.SpotLight; // on the goggles: only they can see it
  private flares: THREE.Sprite[] = [];
  private tubes: { mat: THREE.MeshBasicMaterial; color: THREE.Color }[] = []; // the glass of the ceiling lamps
  private flood: THREE.PointLight | null = null;
  private shaft: Spot[] = []; // the silo's squares
  private beams: THREE.Mesh[] = [];
  private feet: THREE.Mesh[] = [];
  private burning: { id: number; k: number }[] = []; // which lamp each real light stands at, and how far it has faded in
  private lightAt = { clock: 0, eye: new THREE.Vector3(1e6, 0, 0), moon: 1 };
  private reel: { t: number; run: (t: number, dt: number) => boolean; end?: () => void; done: () => void } | null = null;
  private show = 0; // 0 walking, 1 watching the big screen
  private watching = false;
  private watchFrom = new THREE.Vector3();
  private watchFromQ = new THREE.Quaternion();
  private low: boolean;
  private photos: paint.Look | null;
  private outside: Outside | null;
  private frames = 0;
  private gone = false;
  flightReady: Promise<void> = Promise.resolve();
  private slow = 0;
  private cleanups: (() => void)[] = [];
  private wayAt = 0;
  private dressing: ReturnType<typeof dress> = []; // each room's pipes, cabinets and signs
  private parts: { o: THREE.Object3D; x: number; z: number }[] = []; // what stands in one square, and can be left out when a wall hides it
  private hidden: THREE.Object3D[] = [];
  private sight: { key: string; seen: ReturnType<World["inSight"]> } = { key: "", seen: null };
  private spot = new THREE.Vector3();
  private aim = new THREE.Vector3();
  sound = new Sound();
  difficulty: Difficulty = "normal";

  constructor(
    private canvas: HTMLCanvasElement,
    readonly level: Level,
    opened: number,
    readonly emit: (e: GameEvent) => void,
    opts: { quality?: Quality; difficulty?: Difficulty; room?: number; look?: paint.Look | null; outside?: Outside | null } = {},
  ) {
    const quality = opts.quality ?? "medium";
    this.difficulty = opts.difficulty ?? "normal";
    this.low = quality === "low";
    this.photos = opts.look ?? null;
    this.outside = opts.outside ?? null;
    this.solved = opened;
    this.room = Math.max(0, Math.min(opened, opts.room ?? opened));
    this.world = new World(level, opened);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.low, powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.25;
    this.renderer.shadowMap.enabled = true; // even on a slow PC: it is what keeps a torch in its own room
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = new THREE.Color(0x05070a);
    this.scene.fog = new THREE.Fog(0x05070a, 14, 42);
    this.scene.add((this.ambient = new THREE.HemisphereLight(0xa9c0dc, 0x7d7a78, 1.15)));
    this.camera.rotation.order = "YXZ";
    this.scene.add(this.camera); // things in the agent's hand hang on it
    this.finish = new Finish(this.renderer, this.scene, this.camera);
    this.build();
    this.toCheckpoint();
    this.listen();
    this.setQuality(quality);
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
    const p = this.photos;
    const grain = (name: keyof paint.Look, bump: number) => (p ? { normalMap: p[name].normal, normalScale: new THREE.Vector2(bump, bump), roughnessMap: p[name].rough } : {});
    const mats = {
      wall: std({ map: paint.photo(paint.wall(this.level.look?.wall, this.level.look?.panel, this.level.look?.stripe), p?.wall.color, 0.75), ...grain("wall", 0.8), roughness: p ? 1 : 0.85, shadowSide: THREE.DoubleSide }),
      floor: std({ map: paint.photo(paint.floor(), p?.floor.color, 0.7), ...grain("floor", 0.7), roughness: p ? 0.8 : 0.55, metalness: 0.1 }),
      ceiling: std({ map: paint.photo(paint.ceiling(), p?.wall.color, 0.5), roughness: 1 }),
      crate: std(p ? { map: paint.picture(p.wood.color), ...grain("wood", 0.7), color: 0xe0cdb4, roughness: 1, metalness: 0 } : { map: paint.crate() }),
      metal: std({ map: paint.photo(paint.metal(), p?.steel.color, 0.8), roughness: 0.62, metalness: 0.35 }),
      dark: std({ color: 0x1a2028, roughness: 0.5, metalness: 0.4 }),
      pillar: std({ map: paint.photo(paint.pillar(this.level.look?.stripe), p?.floor.color, 0.6), ...grain("wall", 0.6), roughness: 0.95 }),
      stone: std({ color: 0x59646f }),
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
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) t?.repeat.set(w / CELL, h / CELL);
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
    const many = (g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Matrix4[], cast: boolean, tone?: (i: number) => THREE.Color) => {
      const mesh = new THREE.InstancedMesh(g, m, at.length);
      at.forEach((a, i) => (mesh.setMatrixAt(i, a), tone && mesh.setColorAt(i, tone(i))));
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };
    many(new THREE.PlaneGeometry(CELL, WALL), mats.wall, faces, true); // walls stop torchlight
    many(this.photos ? crateShape(CELL * 0.86, CRATE_HEIGHT) : new THREE.BoxGeometry(CELL * 0.86, CRATE_HEIGHT, CELL * 0.86), mats.crate, crates, true,
      (i) => new THREE.Color().setHSL(0.08 + ((i * 5) % 7) * 0.006, 0.12 + ((i * 3) % 5) * 0.05, 0.62 + ((i * 7) % 9) * 0.042)); // no two from the same tree
    this.scene.add(contact(this.level));

    if (this.level.rocket) this.silo(mats);

    // Lamps: a glowing panel each. The nearest few get a real light (see light()).
    const panel = new THREE.BoxGeometry(1.5, 0.06, 0.34);
    this.level.lamps.forEach((l, id) => {
      const color = new THREE.Color(l.color ?? 0xcfe3ff);
      this.put(new THREE.BoxGeometry(1.62, 0.1, 0.46), mats.dark, mid(l.x), WALL - 0.05, mid(l.z));
      let tube = this.tubes.find((x) => x.color.equals(color));
      if (!tube) this.tubes.push((tube = { mat: new THREE.MeshBasicMaterial(), color }));
      const glow = this.put(panel, tube.mat, mid(l.x), WALL - 0.11, mid(l.z));
      this.parts.push({ o: glow, x: l.x, z: l.z });
      this.lamps.push({ p: new THREE.Vector3(mid(l.x), WALL - 0.35, mid(l.z)), color, id });
    });
    for (let i = 0; i < (this.level.rocket ? 4 : 6); i++) {
      const l = new THREE.PointLight(0xffffff, 0, 13, 1.7);
      this.pool.push(l);
      this.scene.add(l);
    }
    for (let i = 0; i < 2; i++) {
      const s = new THREE.SpotLight(0xfff0cc, 0, 14, 0.5, 0.55, 1.3);
      s.castShadow = true;
      s.shadow.mapSize.set(1024, 1024);
      s.shadow.camera.near = 0.2;
      s.shadow.bias = -0.002;
      this.torches.push(s);
      this.scene.add(s, s.target);
      this.beams.push(this.beam());
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: paint.glow(), color: new THREE.Color(1.5, 1.35, 1.05), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
      flare.visible = false;
      this.flares.push(flare);
      this.scene.add(flare);
    }
    this.infrared = new THREE.SpotLight(0xffffff, 0, 45, 0.95, 1, 0.55);
    this.infrared.position.set(0.12, 0.1, 0);
    this.infrared.target.position.set(0, -0.12, -1);
    this.camera.add(this.infrared, this.infrared.target);

    for (const [n, kind] of Object.entries(this.level.doors)) this.door(Number(n), kind, mats);
    for (const t of [...this.level.terminals, this.level.final]) (t.wrist ? this.scanner(t, mats) : this.desk(t, mats));
    this.bigScreen(mats.dark);
    if (this.level.wires) this.cables(this.level.wires, mats.dark);
    this.level.guards.forEach((g, i) => this.guard(g, i));
    this.level.cameras.forEach((c) => this.watcher(c, mats.dark));
    if (this.level.printer) this.cardPrinter(this.level.printer, mats);
    this.agent = makePerson(3, undefined, true);
    this.agent.root.visible = false;
    this.scene.add(this.agent.root);
    this.wrist = new Wrist();
    this.wrist.root.visible = false;
    this.camera.add(this.wrist.root);
    this.pack(this.scene, [mats.dark, mats.pillar]);
    this.dressing = dress(this.level, this.world, WALL, this.scene);
  }

  /** Things that never move and look the same are drawn as one. */
  private pack(group: THREE.Object3D, materials: THREE.Material[]) {
    for (const material of materials) {
      const all = group.children.filter((o): o is THREE.Mesh => (o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.Mesh).material === material);
      if (all.length < 2) continue;
      const mesh = new THREE.Mesh(mergeGeometries(all.map((o) => (o.updateMatrix(), o.geometry.clone().applyMatrix4(o.matrix)))), material);
      mesh.castShadow = mesh.receiveShadow = true;
      for (const o of all) {
        o.removeFromParent();
        o.geometry.dispose();
      }
      group.add(mesh);
    }
  }

  /** Stands next to the first terminal. The card comes up out of the slot on top. */
  private cardPrinter(at: Spot & { face: Dir }, mats: Record<string, THREE.MeshStandardMaterial>) {
    const g = new THREE.Group();
    g.position.set(mid(at.x), 0, mid(at.z));
    g.rotation.y = FACE_YAW[at.face] + Math.PI;
    this.scene.add(g);
    this.parts.push({ o: g, x: at.x, z: at.z });
    const shell = new THREE.MeshStandardMaterial({ color: 0xb9c2ca, roughness: 0.38, metalness: 0.2 });
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = mats.dark) => {
      const b = this.put(new THREE.BoxGeometry(w, h, d), m, x, y, z, g);
      b.castShadow = true;
      return b;
    };
    box(0.8, 0.84, 0.6, 0, 0.42, 0);
    box(0.7, 0.3, 0.2, 0, 1.0, -0.12, shell);
    box(0.7, 0.24, 0.24, 0, 0.97, 0.16, shell);
    box(0.4, 0.302, 0.04, 0, 1.0, 0.01, mats.dark); // the slot
    this.put(new THREE.PlaneGeometry(0.46, 0.11), new THREE.MeshBasicMaterial({ map: paint.sign([{ text: "AGENT CARDS", color: "#62c8f5", size: 60 }], 512, 122) }), 0, 0.98, 0.283, g);
    const lamp = new THREE.MeshBasicMaterial({ color: 0xf2b33d });
    this.put(new THREE.SphereGeometry(0.018, 12, 10), lamp, 0.3, 1.105, 0.2, g);
    g.updateMatrixWorld();
    this.printer = { slot: g.localToWorld(new THREE.Vector3(0, 1.13, 0.01)), out: new THREE.Vector3(...[STEP[at.face][0], 0, STEP[at.face][1]] as const), lamp };
  }

  /** The student's own card, ready to be printed, held up or scanned. */
  setCard(front: HTMLCanvasElement) {
    const map = paint.toTexture(front);
    if (this.card) {
      const m = (this.card.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial;
      m.map!.dispose();
      m.map = map;
      return;
    }
    this.card = new THREE.Group();
    const size = [0.3, (0.3 * CARD.height) / CARD.width] as const;
    const side = (t: THREE.Texture, turnBy: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(...size), new THREE.MeshBasicMaterial({ map: t, transparent: true, alphaTest: 0.5, color: 0xd6d6d6 }));
      m.rotation.y = turnBy;
      m.position.z = turnBy ? -0.0012 : 0.0012;
      this.card!.add(m);
    };
    side(map, 0);
    side(paint.toTexture(drawCardBack()), Math.PI);
    this.card.visible = false;
    this.scene.add(this.card);
  }

  setQuality(q: Quality) {
    this.low = q === "low";
    // What costs the most is light per pixel: lamps, reflections, and glass in front of everything.
    this.pool.forEach((l, i) => (l.visible = i < (q === "high" ? 5 : 2)));
    if (this.panes) this.panes.mesh.material = q === "high" ? this.panes.shiny : this.panes.plain;
    for (const t of this.torches) t.shadow.mapSize.setScalar(this.low ? 512 : 1024), t.shadow.map?.dispose(), (t.shadow.map = null);
    this.torches[1].visible = q === "high";
    for (const g of this.guards) g.who.root.traverse((o) => (o.castShadow = !this.low));
    for (const f of this.feet) f.castShadow = false;
    this.finish.set(q);
    this.slow = 0;
    this.resize();
    if (this.sky) this.flightReady = this.warmFlight();
  }

  /** Behind the loading screen: every shader is built and every picture sent to the graphics card, so that nothing stutters the first time it is seen. */
  async warm() {
    await this.finish.compile();
    if (this.gone) return;
    const all: [THREE.Object3D, boolean, boolean][] = [];
    this.scene.traverse((o) => all.push([o, o.visible, o.frustumCulled]));
    for (const [o] of all) {
      if (!(o as THREE.Light).isLight) o.visible = true;
      o.frustumCulled = false;
    }
    this.finish.hot(true);
    this.finish.render(0);
    this.finish.hot(false);
    for (const [o, visible, culled] of all) (o.visible = visible), (o.frustumCulled = culled);
    this.finish.render(0);
    if (this.solved >= this.level.terminals.length) this.flightReady = this.warmFlight();
  }

  /** The same for the flight, once the last station is open. Its sky and sun change how everything is lit, so all of it needs other shaders. */
  private async warmFlight() {
    if (!this.rocket) return;
    const sky = this.makeSky();
    const [shown, lit] = [sky.group.visible, this.rocket.lights];
    sky.show(true);
    this.rocket.lit(true);
    const done = this.finish.compile(); // the asking is over at once, the building goes on
    sky.show(shown);
    this.rocket.lit(lit);
    await done;
  }

  makeSky() {
    const cells = this.level.map.flatMap((row, z) => [...row].flatMap((c, x) => (c === "o" ? [{ x, z }] : [])));
    const span = (k: "x" | "z") => (Math.max(...cells.map((c) => c[k])) - Math.min(...cells.map((c) => c[k])) + 1) * CELL;
    const { x, z } = this.rocket!.root.position;
    return (this.sky ??= new Sky(x, z, this.scene, { w: span("x"), d: span("z") }, this.outside));
  }

  /** The open shaft in the middle: glass and a rail around it, walls below and above, stars on top, the rocket inside. */
  private silo(mats: Record<string, THREE.MeshStandardMaterial>) {
    const { map } = this.level;
    const [low, high] = [-6, 13];
    const cells = (this.shaft = map.flatMap((row, z) => [...row].flatMap((c, x) => (c === "o" ? [{ x, z }] : []))));
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd8ee, transparent: true, opacity: 0.1, roughness: 0.1, metalness: 0.4, side: THREE.DoubleSide, depthWrite: false });
    const steel = new THREE.MeshStandardMaterial({ map: paint.photo(paint.sheets(), this.photos?.steel.color, 0.6), roughness: 0.72, metalness: 0.3, side: THREE.DoubleSide });
    /** As many sheets as fit, at their real size. */
    const sheet = (w: number, h: number) => {
      const g = new THREE.PlaneGeometry(w, h);
      const uv = g.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w) / 3, (uv.getY(i) * h) / 3);
      return g;
    };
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
      return mesh;
    };
    this.panes = { mesh: all(new THREE.PlaneGeometry(CELL, WALL), glass, 0, WALL / 2, 0), shiny: glass, plain: new THREE.MeshBasicMaterial({ color: 0x5f8fa3, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }) };
    all(sheet(CELL, -low), steel, 0, low / 2, 0);
    all(sheet(CELL, high - WALL), steel, 0, (high + WALL) / 2, 0);
    all(new THREE.BoxGeometry(CELL, 0.08, 0.1), rail, 0, 1, 0.02);
    all(new THREE.BoxGeometry(CELL, 0.14, 0.16), mats.dark, 0, 0.07, 0);
    all(new THREE.BoxGeometry(CELL, 0.14, 0.16), mats.dark, 0, WALL - 0.07, 0);
    all(new THREE.BoxGeometry(0.07, WALL, 0.1), mats.dark, CELL / 2, WALL / 2, 0);
    all(new THREE.BoxGeometry(CELL, 0.08, 0.05), new THREE.MeshBasicMaterial({ color: 0xffd9a0 }), 0, WALL + 1.6, -0.04);
    const [cx, cz] = [cells.reduce((n, c) => n + mid(c.x), 0) / cells.length, cells.reduce((n, c) => n + mid(c.z), 0) / cells.length];
    const floor = this.put(sheet(CELL * 8, CELL * 8), steel, cx, low, cz);
    floor.rotation.x = -Math.PI / 2;
    const stars: number[] = [];
    for (let i = 0; i < 260; i++) stars.push(cx + (Math.random() - 0.5) * 70, 45 + Math.random() * 12, cz + (Math.random() - 0.5) * 70);
    const sky = new THREE.BufferGeometry();
    sky.setAttribute("position", new THREE.Float32BufferAttribute(stars, 3));
    this.scene.add((this.stars = new THREE.Points(sky, new THREE.PointsMaterial({ color: 0xdfe9ff, size: 0.28, fog: false }))));
    for (const [x, y, z] of [[-3.5, 4, 3]]) {
      const l = new THREE.PointLight(0xffe2bd, 120, 24, 1.5);
      l.position.set(cx + x, y, cz + z);
      this.flood = l;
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
    this.parts.push({ o: g, x, z });
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff3b3b });
    for (const s of [-1, 1]) {
      const label = paint.sign([{ text: kind === "vault" ? "THE VAULT" : `DOOR ${n}`, color: "#f2b33d", size: 84 }], 512, 160, "#0b0f14");
      const plate = this.put(new THREE.PlaneGeometry(0.95, 0.3), new THREE.MeshBasicMaterial({ map: label }), 0, 2.86, s * (CELL / 2 + 0.02), g);
      if (s < 0) plate.rotation.y = Math.PI;
      this.put(new THREE.BoxGeometry(CELL, WALL - 2.55, 0.12), mats.dark, 0, (WALL + 2.55) / 2, s * (CELL / 2 - 0.08), g);
      this.put(new THREE.BoxGeometry(0.5, 0.06, 0.05), lampMat, 0, 2.6, s * (CELL / 2 + 0.01), g);
      for (const e of [-1, 1]) this.put(new THREE.BoxGeometry(0.14, 2.55, CELL), mats.dark, e * (CELL / 2 - 0.07), 1.275, 0, g);
    }
    this.pack(g, [mats.dark]);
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
      const steel = new THREE.MeshStandardMaterial({ color: 0xa9b4bf, roughness: this.photos ? 0.7 : 0.32, metalness: 0.9, roughnessMap: this.photos?.steel.rough ?? null, normalMap: this.photos?.steel.normal ?? null, normalScale: new THREE.Vector2(0.4, 0.4) });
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
    this.parts.push({ o: g, x: t.x, z: t.z });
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
    for (let r = 0; r < 3; r++) box(0.56, 0.012, 0.035, 0, 0.985, 0.24 + r * 0.055, mats.stone);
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
      marker(),
      new THREE.MeshBasicMaterial({ color: 0xf2b33d, vertexColors: true, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
      0, WALL / 2, 0, g,
    );
    const set = (done: boolean) => {
      mat.map?.dispose();
      mat.map = face(done);
      halo.material.color.set(done ? 0x3ddc8f : 0xf2b33d);
    };
    this.pack(g, [mats.dark, mats.metal, mats.stone]);
    if (t.lock && t.lock <= this.solved) set(true);
    this.desks.set(t.lock, { set, beam });
  }

  /** Beside a door that is hacked with the arm screen: a small reader on the frame, and the light that marks the way. */
  private scanner(t: Terminal, mats: Record<string, THREE.MeshStandardMaterial>) {
    const g = new THREE.Group();
    g.position.set(mid(t.x), 0, mid(t.z));
    g.rotation.y = FACE_YAW[t.face] + Math.PI;
    this.scene.add(g);
    this.parts.push({ o: g, x: t.x, z: t.z });
    const at = new THREE.Vector3(CELL / 2 + 0.24, 1.38, CELL / 2 + 0.04);
    this.put(new THREE.BoxGeometry(0.3, 0.44, 0.07), mats.dark, at.x, at.y, at.z, g).castShadow = true;
    const face = (done: boolean) => paint.sign([{ text: `${t.lock}`, color: done ? "#3ddc8f" : "#62c8f5", size: 150 }, { text: done ? this.level.signs.done : "LINK", color: done ? "#3ddc8f" : "#9fd8f0", size: 62 }], 256, 380);
    const mat = new THREE.MeshBasicMaterial({ map: face(false) });
    this.put(new THREE.PlaneGeometry(0.24, 0.36), mat, at.x, at.y, at.z + 0.037, g);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: paint.glow(), color: 0x62c8f5, transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.scale.set(1.3, 1.4, 1);
    halo.position.set(at.x, at.y, at.z + 0.1);
    g.add(halo);
    const beam = this.put(
      marker(),
      new THREE.MeshBasicMaterial({ color: 0x62c8f5, vertexColors: true, transparent: true, opacity: 0.09, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }),
      0, WALL / 2, CELL / 2 + 0.5, g,
    );
    const set = (done: boolean) => {
      mat.map?.dispose();
      mat.map = face(done);
      halo.material.color.set(done ? 0x3ddc8f : 0x62c8f5);
    };
    if (t.lock <= this.solved) set(true);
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
    const g = new THREE.BufferGeometry();
    for (const name of ["position", "color"]) g.setAttribute(name, new THREE.Float32BufferAttribute(new Float32Array(RAYS * RINGS * 3), 3));
    g.setIndex(Array.from({ length: (RAYS - 1) * (RINGS - 1) }, (_, n) => {
      const a = Math.floor(n / (RAYS - 1)) * RAYS + (n % (RAYS - 1));
      return [a, a + RAYS, a + 1, a + 1, a + RAYS, a + RAYS + 1];
    }).flat());
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffe2a0, vertexColors: true, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
    m.userData = { range, half };
    m.frustumCulled = false;
    this.scene.add(m);
    return m;
  }

  /** The light on the floor in front of a guard or camera, where they look. A torch held out straight reaches the floor some steps ahead, not at the feet. It is cut off where a wall or a closed door is. */
  private spread(m: THREE.Mesh, x: number, z: number, yaw: number) {
    const { half } = m.userData as { half: number };
    const range = m.userData.range * DIFFICULTY[this.difficulty].sight;
    const [p, c] = [m.geometry.attributes.position, m.geometry.attributes.color] as THREE.BufferAttribute[];
    for (let i = 0; i < RAYS; i++) {
      const a = yaw - half + (2 * half * i) / (RAYS - 1);
      const [dx, dz] = [-Math.sin(a), -Math.cos(a)];
      const far = this.world.reach(x, z, dx, dz, range);
      const side = Math.min(1, 6 * (1 - Math.abs((2 * i) / (RAYS - 1) - 1))); // a soft edge, but one you can trust
      for (let r = 0; r < RINGS; r++) {
        const d = Math.min(far, FAN_START + ((range - FAN_START) * r) / (RINGS - 1));
        const k = side * Math.min(1, r / 1.5) * (1 - (0.8 * d) / range);
        p.setXYZ(r * RAYS + i, x + dx * d, 0.03, z + dz * d);
        c.setXYZ(r * RAYS + i, k, k, k);
      }
    }
    p.needsUpdate = c.needsUpdate = true;
  }

  /** A torch beam in the dusty air: a hollow cone whose every line ends at the wall, floor or ceiling it meets. */
  private beam() {
    const g = new THREE.BufferGeometry();
    const n = (AROUND + 1) * ALONG;
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("fade", new THREE.Float32BufferAttribute(new Float32Array(n), 1));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3));
    const index: number[] = [];
    for (let r = 0; r < ALONG - 1; r++)
      for (let i = 0; i < AROUND; i++) {
        const a = r * (AROUND + 1) + i;
        index.push(a, a + 1, a + AROUND + 1, a + 1, a + AROUND + 2, a + AROUND + 1);
      }
    g.setIndex(index);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { strength: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      // Brightest where one looks through the most lit air, the middle, and soft at the sides.
      vertexShader: "attribute float fade; varying float f; varying vec3 n, v; void main() { f = fade; n = normal; v = cameraPosition - position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform float strength; varying float f; varying vec3 n, v;
        void main() {
          float thick = abs(dot(normalize(n), normalize(v)));
          gl_FragColor = vec4(vec3(1.0, 0.9, 0.68) * f * strength * thick * sqrt(thick), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    m.frustumCulled = false;
    this.scene.add(m);
    return m;
  }

  private shine(m: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3, strength: number) {
    m.visible = strength > 0.01;
    if (!m.visible) return;
    (m.material as THREE.ShaderMaterial).uniforms.strength.value = strength;
    const ahead = to.clone().sub(from).normalize();
    const right = new THREE.Vector3().crossVectors(ahead, new THREE.Vector3(0, 1, 0)).normalize();
    const up = new THREE.Vector3().crossVectors(right, ahead);
    const [p, f, n] = [m.geometry.attributes.position, m.geometry.attributes.fade, m.geometry.attributes.normal] as THREE.BufferAttribute[];
    const out = new THREE.Vector3();
    const ray = new THREE.Vector3();
    for (let i = 0; i <= AROUND; i++) {
      const a = (i / AROUND) * Math.PI * 2;
      ray.copy(ahead).addScaledVector(right, Math.cos(a) * 0.36).addScaledVector(up, Math.sin(a) * 0.36).normalize();
      out.copy(right).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a)).addScaledVector(ahead, -0.36);
      const flat = Math.hypot(ray.x, ray.z);
      let far = this.world.reach(from.x, from.z, ray.x / flat, ray.z / flat, 9 * flat) / flat;
      if (ray.y < 0) far = Math.min(far, from.y / -ray.y);
      if (ray.y > 0) far = Math.min(far, (WALL - from.y) / ray.y);
      for (let r = 0; r < ALONG; r++) {
        const d = (far * r) / (ALONG - 1);
        p.setXYZ(r * (AROUND + 1) + i, from.x + ray.x * d, from.y + ray.y * d, from.z + ray.z * d);
        f.setX(r * (AROUND + 1) + i, 0.15 * Math.max(0, 1 - d / 9) ** 2);
        n.setXYZ(r * (AROUND + 1) + i, out.x, out.y, out.z);
      }
    }
    p.needsUpdate = f.needsUpdate = n.needsUpdate = true;
  }

  private guard(g: Level["guards"][number], i: number) {
    const loop: Spot[] = [];
    g.path.forEach((p, k) => loop.push(...(this.world.route(p, g.path[(k + 1) % g.path.length]) ?? [])));
    const who = makePerson(i, this.level.look?.uniforms);
    this.scene.add(who.root);
    const feet = footShadow();
    who.root.add(feet);
    this.feet.push(feet);
    const s: GuardState = {
      who, fan: this.fan(9, 0.55), path: g.path, loop, step: 0, x: 0, z: 0, speed: g.speed ?? 1.25, phase: i, amount: 0, mode: "round", wait: 0,
      way: [], leavesAfter: g.leavesAfter, gone: false, room: this.world.room(g.path[0].x, g.path[0].z) ?? 0, rest: 0,
      alarm: 0, eye: new THREE.Vector3(), yaw: 0, range: 11, half: 0.6, seesNow: false,
    };
    this.guards.push(s);
    this.resetGuard(s);
    // The lock in his room is open: the agent has been here, and he has been asleep ever since.
    if (!s.gone && s.room < this.solved) this.layDown(s);
  }

  /** Asleep on the floor. He lies on his left side, so there has to be room on that side. */
  layDown(g: GuardState, yaw = this.bed(g)) {
    g.mode = "asleep";
    g.alarm = g.amount = 0;
    g.yaw = yaw;
    g.who.down.k = 1;
    g.fan.visible = false;
    g.who.walk(0, 0, "walk", this.clock);
    g.who.root.position.set(g.x, 0, g.z);
    g.who.root.rotation.y = g.yaw;
  }

  /** The way he has to face to lie down here: the smallest turn that leaves a free square on his left. */
  bed(g: { x: number; z: number; yaw: number }) {
    const free = [0, 1, 2, 3].map((n) => (n * Math.PI) / 2).filter((a) => [0.8, 1.35].every((d) => !this.world.solid(cellOf(g.x - Math.cos(a) * d), cellOf(g.z + Math.sin(a) * d))));
    return free.sort((a, b) => Math.abs(turn(a - g.yaw)) - Math.abs(turn(b - g.yaw)))[0] ?? g.yaw;
  }

  /** The camera shows the guards a tape from now on. */
  loop(cam: number) {
    this.cams[cam].off = true;
    this.cams[cam].alarm = 0;
    this.wake();
  }

  /** Who in this room would still raise the alarm. Nobody types code with a guard walking around behind them. */
  watched(room: number): "guard" | "camera" | null {
    if (this.guards.some((g) => g.room === room && awake(g))) return "guard";
    return this.cams.some((c) => c.room === room && !c.off) ? "camera" : null;
  }

  resetGuard(g: GuardState) {
    if (g.mode === "asleep") return; // that doesn't wear off
    g.gone = !!g.leavesAfter && this.solved >= g.leavesAfter;
    g.x = mid(g.path[0].x);
    g.z = mid(g.path[0].z);
    g.step = 0;
    g.mode = "round";
    g.way = [];
    g.alarm = g.rest = 0;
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
    this.parts.push({ o: mount, x: c.x, z: c.z });
    this.cams.push({
      base: c.yaw, sweep: c.sweep, t: 0, mount, light, fan: this.fan(12, 0.38), room: this.world.room(c.x, c.z) ?? 0, off: (this.world.room(c.x, c.z) ?? 0) < this.solved,
      alarm: 0, eye: at, yaw: c.yaw, range: 13, half: 0.4, seesNow: false,
    });
  }

  // ---------------------------------------------------------------- input

  private listen() {
    // A key that was down when a terminal opened keeps repeating while it is held: none of that may end up in the student's code.
    const held = new Set<string>();
    const swallow = (e: KeyboardEvent) => {
      if (e.type === "keyup") return void held.delete(e.code);
      if (!e.repeat) return void (this.running ? held.add(e.code) : held.delete(e.code));
      if (this.running || !held.has(e.code)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    for (const name of ["keydown", "keyup"] as const) {
      window.addEventListener(name, swallow, true);
      this.cleanups.push(() => window.removeEventListener(name, swallow, true));
    }
    const on = <T extends Event>(target: EventTarget, name: string, f: (e: T) => void) => {
      target.addEventListener(name, f as EventListener);
      this.cleanups.push(() => target.removeEventListener(name, f as EventListener));
    };
    on<KeyboardEvent>(window, "keydown", (e) => {
      if (!this.running || e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^(Arrow|Space)/.test(e.code)) e.preventDefault();
      if (!e.repeat) {
        if (e.code === "KeyE" || e.code === "Enter") {
          if (this.near !== null || this.can) e.preventDefault();
          this.use();
        }
        if (e.code === "KeyC") this.setCrouch(!this.crouch);
        if (e.code === "KeyN") this.sound.use(), (this.goggles = !this.goggles);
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
    if (this.can) {
      const { what, who } = this.can;
      this.hold();
      return this.emit(what === "guard" ? { type: "sleep", who } : { type: "hack", cam: who });
    }
    if (this.near === null) return;
    if (this.busy) return this.sound.bad();
    this.sound.use();
    this.emit({ type: "use", lock: this.near });
  }

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas;
    if (!w || !h) return;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.finish.resize(w, h);
    if (!this.raf) this.finish.render(0);
  }

  // ---------------------------------------------------------------- what the page can ask for

  play() {
    if (this.running) return;
    this.running = true;
    this.ready();
    this.release();
    this.wake();
  }

  /** Time stops, but the mouse stays ours: for a short scene in the middle of the game. */
  hold() {
    this.running = false;
    this.keys.clear();
  }

  /** Time stops: while a terminal or the pause menu is open, nobody moves. */
  pause() {
    this.running = false;
    this.keys.clear();
    if (document.pointerLockElement === this.canvas) document.exitPointerLock();
  }

  /** A lock was solved: its door opens and the building reacts. Drawn even while the game is paused. `wait`: nothing moves until reveal() in films.ts shows it. */
  solve(lock: number, wait = false) {
    if (lock !== this.solved + 1) return;
    this.solved = lock;
    this.world.open.add(lock);
    this.held = lock;
    this.doors.get(lock)!.open = true;
    this.desks.get(lock)?.set(true);
    if (!wait) this.release();
    for (const g of this.guards) if (g.leavesAfter === lock) this.resetGuard(g);
    if (lock === this.level.terminals.length) this.flightReady = this.warmFlight();
    this.wake();
  }

  /** Lets go of what the last solved lock moves: the rocket's part, the crossed cables, and then the door. */
  release(what: "part" | "door" = "door") {
    const lock = this.held;
    if (!lock) return;
    this.rocket?.add(this.level.rocket![lock]);
    this.loosened = lock;
    if (what === "door") {
      this.held = 0;
      const kind = this.level.doors[lock];
      if (kind === "laser") this.sound.laser();
      else if (kind === "vault") this.sound.vault();
      else this.sound.door();
    }
    this.wake();
  }
  private loosened = 0;

  /** From a click, before a film: the browser gives us sound and the mouse only then. */
  ready() {
    this.sound.wake();
    this.grab();
  }

  /** Back to the door of the room the agent is in: never to one they haven't reached yet. */
  toCheckpoint() {
    this.cut();
    this.lights(false);
    const c = this.level.checkpoints[this.room];
    this.x = mid(c.x);
    this.z = mid(c.z);
    this.yaw = c.yaw;
    this.pitch = 0;
    this.keys.clear();
    this.alarm = 0;
    if (this.crouch) this.setCrouch(false);
    if (this.can) this.emit({ type: "can", what: (this.can = null) });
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

  /** Plays a film (films.ts): `run` moves everything, the camera too, and returns true when it is over. */
  film(run: (t: number, dt: number) => boolean, end?: () => void): Promise<void> {
    this.cut();
    return new Promise((done) => {
      this.reel = { t: 0, run, end, done };
      this.wake();
    });
  }

  /** Ends the film that is playing, if any. */
  cut() {
    const r = this.reel;
    if (!r) return;
    this.reel = null;
    r.end?.();
    r.done();
    this.wake();
  }

  /** Jump ahead in the film. */
  skipTo(t: number) {
    if (this.reel) this.reel.t = Math.max(this.reel.t, t);
  }

  /** The building's lights, on or off. `now`: without the half second it takes. */
  lights(on: boolean, now = false) {
    this.lit = on;
    if (now) this.power = on ? 1 : 0;
    if (now || this.power !== (on ? 1 : 0)) this.wake();
  }

  /** Puts the camera back behind the agent's eyes. */
  own() {
    this.bare = false;
    this.camera.fov = 72;
    this.camera.updateProjectionMatrix();
    if (this.card) this.card.visible = false;
    this.agent.root.visible = false;
    this.place();
  }

  /** What a camera sees right now, as a small picture: with the agent in it, or the empty room. */
  snap(cam: number, live: boolean): string {
    const c = this.cams[cam];
    const { camera, agent, wrist } = this;
    const [at, q, fov, worn, up] = [camera.position.clone(), camera.quaternion.clone(), camera.fov, this.goggles, wrist.root.visible];
    this.goggles = true;
    wrist.root.visible = c.mount.visible = c.fan.visible = false;
    agent.root.visible = live;
    agent.root.position.set(this.x, 0, this.z);
    agent.root.rotation.y = Math.atan2(this.x - c.eye.x, this.z - c.eye.z);
    agent.walk(0, 0, "hack", this.clock);
    camera.position.copy(c.eye);
    camera.lookAt(this.x, 1, this.z);
    const far = Math.hypot(this.x - c.eye.x, this.z - c.eye.z); // zoomed in, so that one sees who stands there
    camera.fov = Math.max(14, Math.min(58, (2 * Math.atan(2.3 / far) * 180) / Math.PI));
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.cull();
    this.light();
    this.finish.render(0);
    this.uncull();
    const small = document.createElement("canvas");
    [small.width, small.height] = [560, 260];
    const { width: w, height: h } = this.canvas;
    const cut = Math.min(w / 560, h / 260);
    small.getContext("2d")!.drawImage(this.canvas, (w - 560 * cut) / 2, (h - 260 * cut) / 2, 560 * cut, 260 * cut, 0, 0, 560, 260);
    agent.root.visible = false;
    c.mount.visible = true;
    c.fan.visible = !c.off;
    wrist.root.visible = up;
    this.goggles = worn;
    camera.position.copy(at);
    camera.quaternion.copy(q);
    camera.fov = fov;
    camera.updateProjectionMatrix();
    this.wake();
    return small.toDataURL("image/jpeg", 0.8);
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
      can: this.can, busy: this.busy, dark: this.night, power: this.power, running: this.running, low: this.low, quality: this.finish.quality, room: this.room, film: this.reel?.t ?? null, crouch: this.crouch,
      guards: this.guards.map((g) => ({ x: g.x, z: g.z, yaw: g.yaw, room: g.room, mode: g.mode, gone: g.gone })), cams: this.cams.map((c) => c.off), draws: this.renderer.info.render.calls, frames: this.frames,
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
    this.gone = true;
    this.reel?.done();
    this.reel = null;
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
    this.wrist.dispose();
    this.finish.dispose();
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
    const real = Math.max(0, (now - this.last) / 1000); // a frame can carry a time from just before it was asked for
    const dt = Math.min(0.05, real);
    this.last = now;
    this.frames++;
    this.clock += dt;
    if (this.running) {
      this.tick(dt);
      this.compass(now);
      this.slow = real > 0.034 && real < 0.5 ? this.slow + 1 : Math.max(0, this.slow - 2);
      if (this.slow > 90 && !this.low) {
        const q = this.finish.quality === "high" ? "medium" : "low";
        this.setQuality(q);
        this.emit({ type: "quality", quality: q });
      }
    }
    const busy = this.animate(dt);
    this.cull();
    this.light();
    this.finish.render(dt);
    this.uncull();
    // A film that just ended or began may have asked for the next frame already: asking twice would leave two loops running for good.
    if ((this.running || busy) && !this.raf) this.raf = requestAnimationFrame(this.frame);
  };

  /** One step of game time, without drawing. */
  private tick(dt: number) {
    this.walk(dt);
    const room = this.world.room(cellOf(this.x), cellOf(this.z));
    if (room !== null && room !== this.room) {
      this.room = room;
      this.emit({ type: "room", room });
    }
    this.guards.forEach((g) => this.patrol(g, dt));
    this.cams.forEach((c) => this.sweep(c, dt));
    this.judge();
  }

  private walk(dt: number) {
    const k = (...c: string[]) => c.some((x) => this.keys.has(x));
    this.yaw += ((k("ArrowLeft", "KeyQ") ? 1 : 0) - (k("ArrowRight") ? 1 : 0)) * 2.1 * dt;
    let f = (k("KeyW", "ArrowUp") ? 1 : 0) - (k("KeyS", "ArrowDown") ? 1 : 0);
    let r = (k("KeyD") ? 1 : 0) - (k("KeyA") ? 1 : 0);
    const n = Math.hypot(f, r);
    const run = k("ShiftLeft", "ShiftRight") && !this.crouch;
    const speed = this.crouch ? 1.9 : run ? 4.6 : 2.9;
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
        if (!this.crouch) this.hear(DIFFICULTY[this.difficulty][run ? "hears" : "steps"]);
      }
    }
    this.eye += ((this.crouch ? EYE_LOW : EYE) - this.eye) * Math.min(1, dt * 10);
    this.place();
    let near: number | null = null;
    for (const t of [...this.level.terminals, this.level.final]) {
      if (t.wrist && t.lock <= this.solved) continue; // hacked: the door is open
      const s = standAt(t);
      const [dx, dz] = [mid(t.x) - this.x, mid(t.z) - this.z];
      const facing = Math.abs(turn(Math.atan2(-dx, -dz) - this.yaw)) < 1;
      if (Math.hypot(mid(s.x) - this.x, mid(s.z) - this.z) < 1.15 && facing) near = t.lock;
    }
    const busy = near === null ? null : this.watched(near ? near - 1 : this.level.terminals.length);
    if (near !== this.near || busy !== this.busy) {
      this.near = near;
      this.busy = busy;
      this.emit({ type: "near", lock: near, busy });
    }
    const can = this.chance();
    if (can?.what !== this.can?.what) this.emit({ type: "can", what: can?.what ?? null });
    this.can = can;
  }

  /** What E would do besides opening a terminal: a guard who doesn't know that the agent stands right behind him, or a camera in view. */
  private chance(): { what: "guard" | "camera"; who: number } | null {
    const looksAt = (x: number, z: number) => Math.abs(turn(Math.atan2(this.x - x, this.z - z) - this.yaw));
    const back = this.guards.findIndex((g) => {
      const d = Math.hypot(g.x - this.x, g.z - this.z);
      return awake(g) && d < REACH && g.mode !== "look" && looksAt(g.x, g.z) < 1 && Math.abs(turn(Math.atan2(g.x - this.x, g.z - this.z) - g.yaw)) > 2;
    });
    if (back >= 0) return { what: "guard", who: back };
    // A camera takes a while to hack: only from a dark doorway, or once nobody walks around here any more.
    if (!this.world.shelter(cellOf(this.x), cellOf(this.z)) && this.watched(this.room) === "guard") return null;
    const cam = this.cams.findIndex((c) => {
      if (c.off || c.room !== this.room || c.seesNow || looksAt(c.eye.x, c.eye.z) > 0.22) return false;
      const up = Math.atan2(c.eye.y - this.eye, Math.hypot(c.eye.x - this.x, c.eye.z - this.z));
      return Math.abs(up - this.pitch) < 0.45 && this.world.sees({ x: this.x, y: this.eye, z: this.z }, c.eye);
    });
    return cam >= 0 ? { what: "camera", who: cam } : null;
  }

  place() {
    const bob = Math.sin((this.stride / 0.85) * Math.PI) * 0.028;
    this.camera.position.set(this.x, this.eye + bob, this.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  /** Running feet: guards close by come to look. */
  private hear(metres: number) {
    for (const g of this.guards)
      if (awake(g) && Math.hypot(g.x - this.x, g.z - this.z) < metres && this.search(g)) this.sound.notice();
  }

  private search(g: GuardState): boolean {
    const fresh = g.mode === "round" || g.mode === "wait";
    const way = this.world.route({ x: cellOf(g.x), z: cellOf(g.z) }, { x: cellOf(this.x), z: cellOf(this.z) });
    if (!way || way.length > 14) return false;
    g.mode = "search";
    g.way = way;
    return fresh;
  }

  patrol(g: GuardState, dt: number) {
    if (g.gone) return;
    if (g.mode === "asleep") return g.who.walk(0, 0, "walk", this.clock); // he breathes
    let to: Spot | undefined;
    if (g.mode === "round") to = g.loop[g.step];
    else if (g.mode === "search") to = g.way[0];
    let want = g.yaw;
    let moving = 0;
    if (g.mode === "round" && g.rest > 0) g.rest -= dt;
    else if (g.mode === "look" || g.mode === "wait") {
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
        if (g.mode === "round") {
          if (g.path.some((p) => p.x === to.x && p.z === to.z)) g.rest = 1.7;
          g.step = (g.step + 1) % g.loop.length;
        } else {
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
        const go = off > 1 ? 0 : g.speed * DIFFICULTY[this.difficulty].speed * (g.mode === "round" ? 1 : 1.35) * (1 - off * 0.5);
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
    g.who.walk(g.phase, g.amount, g.mode === "look" ? "point" : "walk", this.clock);
    g.who.head.rotation.y = g.mode === "wait" || g.rest > 0 ? Math.sin(this.clock * 1.8) * 0.6 : Math.sin(this.clock * 0.6 + g.phase * 0.05) * 0.2;
    g.who.root.position.set(g.x, 0, g.z);
    g.who.root.rotation.y = g.yaw;
    g.eye.set(g.x, 1.68, g.z);
    const was = g.alarm;
    this.look(g, dt);
    if (was < 0.35 && g.alarm >= 0.35 && (g.mode === "round" || g.mode === "wait")) {
      g.mode = "look";
      g.wait = 1.1;
      this.sound.notice();
    }
    this.tint(g, g.fan);
    this.spread(g.fan, g.x, g.z, g.yaw);
  }

  private sweep(c: CameraState, dt: number) {
    c.fan.visible = !c.off;
    (c.light.material as THREE.MeshBasicMaterial).color.set(c.off ? 0x3ddc8f : c.alarm > 0.05 ? 0xffd23b : 0xff3b3b);
    if (!c.seesNow) c.t += dt;
    c.yaw = c.base + Math.sin(c.t * 0.55) * c.sweep;
    c.mount.rotation.set(-0.35, c.yaw, 0);
    if (c.off) return void ((c.alarm = 0), (c.seesNow = false)); // it goes on turning, as if nothing had happened
    this.look(c, dt);
    this.tint(c, c.fan);
    this.spread(c.fan, c.eye.x, c.eye.z, c.yaw);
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
    const { sight, notice } = DIFFICULTY[this.difficulty];
    const range = s.range * sight;
    const inView = d < range && (off < s.half || (d < 1.1 && off < 1.75)); // up close he notices what is beside him, but not behind
    s.seesNow = inView && !this.world.shelter(cellOf(this.x), cellOf(this.z)) && this.world.sees({ x: s.eye.x, y: s.eye.y, z: s.eye.z }, { x: this.x, y: this.eye, z: this.z });
    const near = 1 - d / range;
    const rate = notice * (0.35 + 1.7 * near * near) * (this.crouch ? 0.6 : 1);
    s.alarm = Math.max(0, Math.min(1, s.alarm + (s.seesNow ? rate : -0.4) * dt));
  }

  private judge() {
    const now = Math.max(0, ...this.guards.filter(awake).map((g) => g.alarm), ...this.cams.map((c) => c.alarm));
    if (Math.abs(now - this.alarm) > 0.02 || (now === 0 && this.alarm !== 0)) this.emit({ type: "alarm", level: now });
    this.alarm = now;
    if (now >= 1) {
      this.sound.caught();
      this.pause();
      this.lights(true);
      const guard = this.guards.findIndex((g) => awake(g) && g.alarm >= 1);
      this.culprit = guard >= 0 ? guard : this.cams.findIndex((c) => c.alarm >= 1);
      this.emit({ type: "caught", by: guard >= 0 ? "guard" : "camera", who: this.culprit });
    }
  }

  private compass(now: number) {
    if (now - this.wayAt < 200) return;
    this.wayAt = now;
    if (!DIFFICULTY[this.difficulty].compass) return;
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
    if (this.power !== (this.lit ? 1 : 0)) {
      this.power = Math.max(0, Math.min(1, this.power + (this.lit ? dt : -dt) / 0.5));
      busy = true;
    }
    for (const [n, d] of this.doors) {
      const laser = this.level.doors[n] === "laser";
      if (d.open && d.k < 1 && n !== this.held) {
        d.k = Math.min(1, d.k + dt / (this.level.doors[n] === "vault" ? 3 : 1.1));
        d.move(d.k);
        busy = true;
      } else if (laser && !d.open) d.move(0);
    }
    if (this.wires && this.solved >= this.level.wires!.lock && this.wires.k < 1 && (!this.held || this.loosened === this.held)) {
      this.wires.k = Math.min(1, this.wires.k + dt / 1.6);
      this.wires.set(this.wires.k);
      busy = true;
    }
    const goal = this.level.terminals[this.solved]?.lock ?? 0;
    for (const [lock, d] of this.desks) {
      const at = d.beam.getWorldPosition(this.spot);
      const far = Math.hypot(at.x - this.camera.position.x, at.z - this.camera.position.z);
      d.beam.visible = lock === goal && !this.reel && this.near !== lock && far > 1.6; // it marks the way, not the place itself
      (d.beam.material as THREE.MeshBasicMaterial).opacity = (0.13 + Math.sin(this.clock * 2.5) * 0.04) * (this.night ? 0.5 : 1); // goggles make the most of it
    }
    this.feet.forEach((f, i) => (f.scale.x = 1 + 1.1 * this.guards[i].who.down.k)); // he takes more floor lying down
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
      const away = Math.max(size.height / 2 / tan, size.width / 2 / tan / this.camera.aspect) * 1.2; // room above the board for what is being said
      const dir = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion);
      this.camera.position.lerpVectors(this.watchFrom, mesh.position.clone().addScaledVector(dir, away).add(new THREE.Vector3(0, size.height * 0.05, 0)), e);
      this.camera.quaternion.slerpQuaternions(this.watchFromQ, mesh.quaternion, e);
    }
    if (this.reel) {
      const r = this.reel;
      r.t += dt;
      if (r.run(r.t, dt) && this.reel === r) this.cut();
      return true;
    }
    return busy;
  }

  /** Leaves out what walls and closed doors hide, for this one picture. */
  private cull() {
    const { x, y, z } = this.camera.position;
    const key = `${Math.round(x * 4)},${Math.round(z * 4)},${this.world.open.size}`; // worked out again every 25 cm
    if (key !== this.sight.key) this.sight = { key, seen: this.world.inSight(x, z) };
    const { seen } = this.sight;
    if (!seen || y < 0 || y > WALL) return; // a film's camera can be anywhere
    const hide = (o: THREE.Object3D, cx: number, cz: number) => {
      if (!o.visible || seen(cx, cz)) return;
      o.visible = false;
      this.hidden.push(o);
    };
    for (const p of this.parts) hide(p.o, p.x, p.z);
    for (const d of this.dressing) if (!d.cells.some((c) => seen(c.x, c.z))) hide(d.o, d.cells[0].x, d.cells[0].z);
    for (const g of this.guards) hide(g.who.root, cellOf(g.x), cellOf(g.z)); // the glow on the floor and the torch stay: they reach further
  }

  private uncull() {
    for (const o of this.hidden) o.visible = true;
    this.hidden.length = 0;
  }

  /** A few real lights, moved to the lamps and torches closest to the agent. */
  private light() {
    const eye = this.camera.position;
    // Old lamps don't come on all at once.
    const on = (DARK + (1 - DARK) * (this.lit && this.power < 1 && Math.sin(this.power * 37) < -0.2 ? this.power * 0.3 : this.power)) * this.dim;
    this.ambient.intensity = (this.low ? 1.7 : 1.15) * on; // "low" goes without reflections: this makes up for it
    this.scene.environmentIntensity = 0.32 * on;
    for (const x of this.tubes) x.mat.color.copy(x.color).multiplyScalar(1.7 * Math.max(0.02, on - DARK));
    const night = this.goggles && !this.bare && this.power < 0.5;
    if (night !== this.night) {
      this.finish.night((this.night = night));
      this.emit({ type: "goggles", on: night });
    }
    this.infrared.intensity = night ? 5 : 0;
    // Real lights only for lamps in sight: they have no shadows, so one behind a wall would shine right through it. A light fades
    // out before it moves to another lamp; only where a film cuts does it jump.
    const seen = eye.y < 0 || eye.y > WALL ? null : this.sight.seen;
    const cut = eye.distanceToSquared(this.lightAt.eye) > 4;
    const step = cut ? 1 : Math.max(0, this.clock - this.lightAt.clock) / 0.3;
    this.lightAt.clock = this.clock;
    this.lightAt.eye.copy(eye);
    const count = this.pool.filter((l) => l.visible).length;
    const near = this.lamps.filter((l) => !seen || seen(cellOf(l.p.x), cellOf(l.p.z))).sort((a, b) => a.p.distanceToSquared(eye) - b.p.distanceToSquared(eye)).slice(0, count);
    const free = near.filter((l) => !this.burning.some((b, i) => i < count && b?.id === l.id));
    this.pool.forEach((l, i) => {
      const at = (this.burning[i] ??= { id: -1, k: 0 });
      const stays = near.some((n) => n.id === at.id);
      if (!stays) at.k = Math.max(0, at.k - step);
      if (!stays && at.k === 0) at.id = (i < count ? free.shift()?.id : undefined) ?? -1;
      if (near.some((n) => n.id === at.id)) at.k = Math.min(1, at.k + step);
      const lamp = this.lamps[at.id];
      if (!lamp) return void (l.intensity = 0);
      l.position.copy(lamp.p);
      l.color.copy(lamp.color);
      l.intensity = 26 * on * at.k * Math.max(0, Math.min(1, (24 - lamp.p.distanceTo(eye)) / 8));
    });
    if (this.flood) { // the moon looks into the silo, and through its glass: not into rooms from where one can't see it
      const open = !seen || this.shaft.some((c) => seen(c.x, c.z)) ? 1 : 0;
      this.lightAt.moon += Math.sign(open - this.lightAt.moon) * Math.min(step, Math.abs(open - this.lightAt.moon));
      this.flood.intensity = 120 * Math.max(0.11 * this.dim, on) * this.lightAt.moon;
    }
    const who = this.guards.filter(awake).sort((a, b) => Math.hypot(a.x - eye.x, a.z - eye.z) - Math.hypot(b.x - eye.x, b.z - eye.z));
    this.torches.forEach((t, i) => {
      const g = who[i];
      const d = g ? Math.hypot(g.x - eye.x, g.z - eye.z) : 99;
      t.intensity = g ? 34 * Math.max(0, Math.min(1, (22 - d) / 5)) : 0;
      if (!g || !t.intensity) return void (this.beams[i].visible = this.flares[i].visible = false);
      const [s, c] = [Math.sin(g.yaw), Math.cos(g.yaw)];
      t.position.set(g.x - s * 0.55 + c * 0.24, 1.25, g.z - c * 0.55 - s * 0.24);
      t.target.position.set(g.x - s * 6, 0.35, g.z - c * 6);
      // Seen from inside, right in front of the torch, the beam would be a pale sheet across the picture.
      const strength = t.visible ? (t.intensity / 34) * Math.max(0, Math.min(1, (d - 1.2) / 2)) : 0;
      const into = Math.max(0, this.spot.copy(eye).sub(t.position).normalize().dot(this.aim.copy(t.target.position).sub(t.position).normalize()));
      this.shine(this.beams[i], t.position, t.target.position, strength * (night ? 0.8 : 1) * (1 - 0.75 * into ** 16));
      // Looking into the torch blinds a little.
      const flare = this.flares[i];
      flare.visible = into > 0.1 && this.world.sees({ x: t.position.x, y: 1.25, z: t.position.z }, { x: eye.x, y: eye.y, z: eye.z });
      flare.position.copy(t.position).addScaledVector(this.aim, 0.04);
      flare.scale.setScalar(0.3 + 1.3 * into ** 8);
      flare.material.opacity = (0.12 + 0.6 * into ** 4) * (night ? 0.3 : 1 - 0.75 * this.power);
    });
  }
}

/** The light that marks the way: strongest at the floor, and gone before it covers the screen behind it. */
function marker() {
  const g = new THREE.CylinderGeometry(0.36, 0.44, WALL, 28, 8, true);
  const y = g.attributes.position;
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: y.count }, (_, i) => Array(3).fill(Math.max(0, 1 - (y.getY(i) / WALL + 0.5) * 1.15) ** 2.2)).flat(), 3));
  return g;
}

/** A wooden crate: planks set back in a frame of beams. */
function crateShape(w: number, h: number) {
  const parts: THREE.BufferGeometry[] = [];
  const t = 0.13;
  // The photograph shows nine planks, one above the other. Each board of the crate is one of them, with the grain along it.
  const seams = [0.008, 0.143, 0.257, 0.378, 0.478, 0.582, 0.702, 0.804, 0.906, 0.992];
  const box = (bw: number, bh: number, bd: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(bw, bh, bd);
    const size = [bw, bh, bd];
    const long = size.indexOf(Math.max(...size));
    const [pos, nor, uv] = [g.attributes.position, g.attributes.normal, g.attributes.uv];
    const k = (parts.length * 5) % 9;
    const [lo, hi] = [seams[k] + 0.006, seams[k + 1] - 0.006];
    for (let n = 0; n < uv.count; n++) {
      const at = [pos.getX(n), pos.getY(n), pos.getZ(n)];
      const out = [nor.getX(n), nor.getY(n), nor.getZ(n)].findIndex((c) => Math.abs(c) > 0.5);
      const along = out === long ? (long + 1) % 3 : long;
      const across = 3 - out - along;
      uv.setXY(n, 0.5 + (parts.length % 4) * 0.1 + at[along] / CELL, 1 - (lo + (hi - lo) * (0.5 + at[across] / size[across])));
    }
    parts.push(g.translate(x, y, z));
  };
  box(w - 0.09, h - 0.09, w - 0.09, 0, 0, 0);
  const planks = 5;
  for (const f of [-1, 1])
    for (let i = 0; i < planks; i++) {
      const y = -h / 2 + t + ((h - 2 * t) / planks) * (i + 0.5);
      box(w - 2 * t, (h - 2 * t) / planks - 0.014, 0.02, 0, y, f * (w / 2 - 0.04));
      box(0.02, (h - 2 * t) / planks - 0.014, w - 2 * t, f * (w / 2 - 0.04), y, 0);
    }
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const [e, k] = [w / 2 - t / 2, h / 2 - t / 2];
      box(w, t, t, 0, a * k, b * e);
      box(t, t, w - 2 * t, b * e, a * k, 0);
      box(t, h - 2 * t, t, a * e, 0, b * e);
    }
  for (let i = 0; i < 6; i++) box(w - 2 * t, 0.02, (w - 2 * t) / 6 - 0.014, 0, h / 2 - 0.025, -w / 2 + t + ((w - 2 * t) / 6) * (i + 0.5));
  return mergeGeometries(parts);
}
