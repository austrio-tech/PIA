// The people: guards, and the agent when a camera watches them. Real scanned-looking men with bones (public/game/people/, made by
// _instructor/game_lab/people). If those files can't be loaded, everyone is a smooth figure made in code instead.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import type { Mouth } from "./sound.ts";
import { weave } from "./textures.ts";

const SKIN = [0xc68e64, 0x8d5a3a, 0xe0b08c, 0x6f4630, 0xb27b52, 0xd49c74];
const UNIFORM = [0x474d40, 0x4d4535, 0x3b4249]; // worn green, brown and grey

export type Pose = "walk" | "talk" | "show" | "point" | "hack";
export type Person = {
  root: THREE.Group; head: THREE.Group; hand: THREE.Group; // hand: the left one, free to hold a card
  mouth: Mouth; // set it while they speak (sound.ts), and the lips follow
  down: { k: number }; // 0 on their feet, 1 fast asleep on the floor, lying on their left side
  walk(phase: number, amount: number, pose?: Pose, clock?: number): void;
};

// ---------------------------------------------------------------- real people

type Move = { from: number; n: number; place?: number[][] }; // which pictures of the movement table; place: where the hips are
type Extras = { bones: string[]; moves: Record<"walk" | "idle" | "talk" | "show" | "point" | "hack", Move> & { sleep?: Move }; turns: string; hand: number[]; torch?: number[]; screen?: number[] };
type Model = {
  scene: THREE.Object3D; bones: string[]; moves: Extras["moves"]; turns: Float32Array; // turns: four numbers per bone, picture after picture
  material: THREE.MeshStandardMaterial; dressed: Map<number, THREE.Material>;
  left: number[]; right: number[]; up: number[]; jaw: number; jawAxis: THREE.Vector3; face: FacePart[];
};
/** A bone of the face: where it rests, and which way is out to the side, up and ahead, as its parent sees it. */
type FacePart = { name: string; at: THREE.Vector3; side: THREE.Vector3; up: THREE.Vector3; ahead: THREE.Vector3 };

const FILES = ["guard-1", "guard-2", "guard-3", "agent"];
const IDLE_SECS = 11.7, TALK_SECS = 12;
let models: Model[] | null = null;
let loading: Promise<void> | null = null;

/** Fetches the people, once. Call it before makePerson(). It never fails: without the files makePerson() uses the simple figures. */
export function loadPeople(): Promise<void> {
  return (loading ??= (async () => {
    try {
      const loader = new GLTFLoader();
      models = await Promise.all(FILES.map(async (f) => prepare((await loader.loadAsync(`/game/people/${f}.glb`)).scene)));
    } catch (e) {
      console.warn("[game] simple people only:", e);
      loading = null; // the next visit may try again
    }
  })());
}

function prepare(scene: THREE.Object3D): Model {
  const x = scene.userData as Extras;
  scene.userData = {};
  const bytes = Uint8Array.from(atob(x.turns), (c) => c.charCodeAt(0));
  const turns = Float32Array.from(new Int16Array(bytes.buffer), (n) => n / 32767);
  scene.updateMatrixWorld(true);
  const bone = (n: string) => scene.getObjectByName("Bip01_" + n)!;
  const place = (o: THREE.Object3D, on: THREE.Object3D, [px, py, pz, qx, qy, qz, qw]: number[]) => {
    o.position.set(px, py, pz);
    o.quaternion.set(qx, qy, qz, qw);
    on.add(o);
  };

  // The head hangs on a joint that is straight when the neck is: turning that joint looks around, on top of what the bones do.
  const [neck, head] = [bone("Neck"), bone("Head")];
  const tilt = neck.getWorldQuaternion(new THREE.Quaternion());
  const straight = new THREE.Group();
  const joint = new THREE.Group();
  joint.name = "look";
  straight.position.copy(head.position);
  straight.quaternion.copy(tilt).invert();
  neck.add(straight.add(joint.add(head)));
  head.position.set(0, 0, 0);
  head.quaternion.premultiply(tilt); // as it was, now that the joint is straight
  scene.updateMatrixWorld(true);
  const b = x.bones.indexOf("Bip01_Head");
  const q = new THREE.Quaternion();
  for (let i = b * 4; i < turns.length; i += x.bones.length * 4) q.fromArray(turns, i).premultiply(tilt).toArray(turns, i);

  const palm = new THREE.Group();
  palm.name = "palm";
  place(palm, bone("L_Hand"), x.hand);
  if (x.torch) place(torch(), bone("R_Hand"), x.torch);
  if (x.screen) place(armScreen(), bone("L_Forearm"), x.screen);

  let material!: THREE.MeshStandardMaterial;
  scene.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isMesh) return;
    m.castShadow = m.receiveShadow = true;
    if (!m.isSkinnedMesh) return;
    material = m.material as THREE.MeshStandardMaterial;
    m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.15); // holds every pose, so it never has to be worked out again
  });
  material.metalnessMap = null;
  for (const t of [material.map, material.normalMap, material.roughnessMap]) t!.anisotropy = 4;
  const jaw = x.bones.indexOf("Bip01_MJaw");
  const jawAxis = new THREE.Vector3(1, 0, 0).applyQuaternion(bone("MJaw").getWorldQuaternion(new THREE.Quaternion()).invert());
  const face = ["MUpperLip", "LUpperlip", "RUpperlip", "LMouthCorner", "RMouthCorner", "MBottomLip", "LMouthBottom", "RMouthBottom", "LEyeBlinkTop", "REyeBlinkTop", "LEyeBlinkBottom", "REyeBlinkBottom", "LInnerEyebrow", "RInnerEyebrow", "LCheek", "RCheek"].flatMap((n): FacePart[] => {
    const o = bone(n);
    if (!o) return []; // the agent wears a mask
    const back = o.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    const x = o.getWorldPosition(new THREE.Vector3()).x;
    const to = (a: number, b: number, c: number) => new THREE.Vector3(a, b, c).applyQuaternion(back);
    return [{ name: o.name, at: o.position.clone(), side: to(Math.abs(x) < 0.004 ? 0 : Math.sign(x), 0, 0), up: to(0, 1, 0), ahead: to(0, 0, -1) }];
  });
  const some = (r: RegExp) => x.bones.flatMap((n, i) => (r.test(n) ? [i] : []));
  const arm = "(Clavicle|UpperArm|Forearm|Hand|Finger)";
  return { scene, bones: x.bones, moves: x.moves, turns, material, dressed: new Map(), left: some(RegExp(`_L_${arm}`)), right: some(RegExp(`_R_${arm}`)), up: some(/_(Neck|Head)$/), jaw, jawAxis, face };
}

/** The cloth in the pictures is grey, and marked in the red part of the roughness picture: here it gets its colour. */
function dress(m: Model, color: number) {
  let done = m.dressed.get(color);
  if (!done) {
    const mat = m.material.clone();
    const tint = { value: new THREE.Color(color) };
    const grey = tint.value.r * 0.3 + tint.value.g * 0.59 + tint.value.b * 0.11;
    tint.value.lerp(new THREE.Color(grey, grey, grey), 0.3).multiplyScalar(3.4); // washed a few times; the grey in the picture is 0.21 in light
    mat.onBeforeCompile = (s) => {
      s.uniforms.tint = tint;
      s.fragmentShader = s.fragmentShader
        .replace("void main() {", "uniform vec3 tint;\nvoid main() {")
        .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, min(diffuseColor.rgb * tint, 1.0), texture2D(roughnessMap, vRoughnessMapUv).r);");
    };
    mat.customProgramCacheKey = () => "people";
    m.dressed.set(color, (done = mat));
  }
  return done;
}

const painted = (g: THREE.BufferGeometry, color: number) => {
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, k) => [c.r, c.g, c.b][k % 3]), 3));
  return g.index ? g.toNonIndexed() : g;
};

/** A hand torch. Its glass is at 0, and it shines along -z. */
function torch() {
  const tube = (front: number, back: number, from: number, to: number, color: number) =>
    painted(new THREE.CylinderGeometry(back, front, to - from, 18).rotateX(Math.PI / 2).translate(0, 0, (from + to) / 2), color);
  const body = new THREE.Mesh(
    mergeGeometries([
      tube(0.026, 0.026, 0.001, 0.03, 0x1b1e22), tube(0.026, 0.0165, 0.03, 0.055, 0x1b1e22), tube(0.0165, 0.0165, 0.055, 0.29, 0x24282d),
      tube(0.0185, 0.0185, 0.29, 0.305, 0x15171a), tube(0.0272, 0.0272, 0.012, 0.018, 0x5a626b),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.25 }),
  );
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.0225, 20).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff2c9).multiplyScalar(1.6) }));
  glass.name = "glass";
  return new THREE.Group().add(body, glass);
}

/** The small screen on the agent's left arm: x runs along the arm to the hand, z out of the glass. */
function armScreen() {
  const strap = (x: number) => painted(new THREE.TorusGeometry(0.047, 0.006, 6, 24).scale(1, 1, 2.6).rotateY(Math.PI / 2).translate(x, 0, 0), 0x0c0d0f);
  const body = new THREE.Mesh(
    mergeGeometries([painted(new RoundedBoxGeometry(0.132, 0.078, 0.02, 3, 0.007).translate(0, 0, 0.055), 0x15181c), strap(-0.045), strap(0.045)]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 }),
  );
  const c = document.createElement("canvas");
  [c.width, c.height] = [192, 112];
  const g = c.getContext("2d")!;
  g.fillStyle = "#04211f";
  g.fillRect(0, 0, 192, 112);
  g.fillStyle = "#0f5f58";
  g.fillRect(0, 0, 192, 16);
  g.fillStyle = "#59ffe0";
  [96, 130, 62, 112, 84].forEach((w, i) => g.fillRect(10 + (i % 3 === 2 ? 14 : 0), 28 + i * 14, w, 6));
  g.fillRect(150, 88, 30, 14);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.114, 0.062).translate(0, 0, 0.0655), new THREE.MeshBasicMaterial({ map }));
  return new THREE.Group().add(body, glass);
}

function realPerson(m: Model, i: number, color: number, agent: boolean): Person {
  const root = new THREE.Group();
  const body = clone(m.scene);
  root.add(body);
  body.traverse((o) => {
    const s = o as THREE.SkinnedMesh;
    if (s.isSkinnedMesh) s.material = dress(m, color);
  });
  const bones = m.bones.map((n) => body.getObjectByName(n)!);
  const [head, hand] = [body.getObjectByName("look") as THREE.Group, body.getObjectByName("palm") as THREE.Group];
  const { turns, moves } = m;
  const size = bones.length * 4;
  const now = new Float32Array(size), other = new Float32Array(size), held = new Float32Array(size), want = new Float32Array(size);
  const nod = new THREE.Quaternion();
  const face = m.face.map((f) => ({ ...f, o: body.getObjectByName(f.name)! }));
  const lips = { open: 0, wide: 0, round: 0 };
  const down = { k: 0 };
  const glass = body.getObjectByName("glass"); // the torch goes out with him
  let blink = 2 + i;
  const nap = new THREE.Vector3();
  /** Lips, eyelids and brows, in millimetres from where they rest. */
  const mimic = (mouth: Mouth, clock: number) => {
    for (const n of ["open", "wide", "round"] as const) lips[n] += (Math.min(1, mouth[n]) - lips[n]) * (mouth[n] > lips[n] ? 0.6 : 0.35);
    const { open: a, wide: e, round: u } = lips;
    if (clock > blink + 0.16) blink = clock + 1.6 + ((i * 7 + clock * 13) % 3.4);
    const shut = Math.max(clock > blink ? Math.sin(((clock - blink) / 0.16) * Math.PI) : 0, Math.min(1, down.k * 5));
    for (const f of face) {
      const n = f.name;
      let [side, up, ahead] = [0, 0, 0];
      if (/Upper/i.test(n)) [side, up, ahead] = [-2 * u + e, 3 * a + 1.5 * e, 6 * u];
      else if (/Corner/.test(n)) [side, up, ahead] = [6 * e - 8 * u, -5 * a + 2 * e, 4 * u - 2 * e];
      else if (/Bottom(Lip)?$/.test(n) && !/Eye/.test(n)) [side, up, ahead] = [-2 * u + e, -2 * a, 6 * u];
      else if (/BlinkTop/.test(n)) up = -11 * shut;
      else if (/BlinkBottom/.test(n)) up = 1.5 * shut;
      else if (/Eyebrow/.test(n)) up = 3 * Math.max(0, a - 0.45);
      else if (/Cheek/.test(n)) up = 1.5 * e;
      f.o.position.copy(f.at).addScaledVector(f.side, side / 1000).addScaledVector(f.up, up / 1000).addScaledVector(f.ahead, ahead / 1000);
    }
    return a;
  };

  /** Mixes b into a, bone by bone, the short way round. */
  const mix = (a: Float32Array, b: Float32Array, t: number, only?: number[]) => {
    for (let n = 0, end = only ? only.length : bones.length; n < end; n++) {
      const j = (only ? only[n] : n) * 4;
      const u = a[j] * b[j] + a[j + 1] * b[j + 1] + a[j + 2] * b[j + 2] + a[j + 3] * b[j + 3] < 0 ? -t : t;
      const [x, y, z, w] = [a[j] * (1 - t) + b[j] * u, a[j + 1] * (1 - t) + b[j + 1] * u, a[j + 2] * (1 - t) + b[j + 2] * u, a[j + 3] * (1 - t) + b[j + 3] * u];
      const l = 1 / Math.sqrt(x * x + y * y + z * z + w * w);
      (a[j] = x * l), (a[j + 1] = y * l), (a[j + 2] = z * l), (a[j + 3] = w * l);
    }
  };
  /** The pose at k (0..1) of a movement, between its two nearest pictures. */
  const pick = (out: Float32Array, move: Move, k: number) => {
    const f = (k - Math.floor(k)) * move.n;
    const [one, two] = [Math.floor(f) % move.n, (Math.floor(f) + 1) % move.n];
    const [p, q] = [(move.from + one) * size, (move.from + two) * size];
    const t = f - Math.floor(f);
    for (let j = 0; j < size; j++) out[j] = turns[p + j] * (1 - t) + turns[q + j] * t;
    return [one, two, t] as const;
  };
  const place = (move: Move, [one, two, t]: readonly [number, number, number], axis: number) => move.place![one][axis] * (1 - t) + move.place![two][axis] * t;

  let k = 0; // goes to 1 while a pose is held
  let last: Pose = "walk";
  const mouth: Mouth = { open: 0, wide: 0, round: 0 };
  return {
    root,
    head,
    hand,
    mouth,
    down,
    walk(phase, amount, pose = "walk", clock = 0) {
      const a = Math.max(0, Math.min(1, amount));
      const s = pick(now, moves.idle, (clock + i * 2.9) / IDLE_SECS);
      const w = pick(other, moves.walk, phase / (Math.PI * 2));
      mix(now, other, a);
      bones[0].position.set(...([0, 1, 2].map((n) => place(moves.idle, s, n) * (1 - a) + place(moves.walk, w, n) * a) as [number, number, number]));

      if (pose !== "walk") last = pose;
      k += ((pose === "walk" ? 0 : 1) - k) * 0.12;
      if (last !== "walk" && k > 0.005) {
        if (last === "talk") {
          // There and back again, so that it never jumps.
          pick(want, moves.talk, 0.01 + 0.97 * Math.abs(((clock / TALK_SECS + i * 0.37) % 2) - 1));
        } else pick(want, moves[last], last === "hack" ? 0.25 + 0.2 * Math.sin(clock * 9) * Math.sin(clock * 3.1) : 0);
        const both = last === "hack" || (agent && last === "talk");
        if (k < 0.13) held.set(pose === "walk" ? held : want);
        for (const part of both ? [m.left, m.right] : [m.left]) {
          mix(held, want, 0.2, part);
          mix(now, held, k, part);
        }
        if (last === "hack") mix(now, want, k, m.up);
      }
      if (glass) glass.visible = down.k < 0.3;
      if (down.k > 0 && moves.sleep) {
        // Straight from whatever he was doing into the fall. At the end he breathes.
        const { from, n: many } = moves.sleep;
        const breath = down.k >= 1 ? 0.25 + 0.25 * Math.sin(clock * 1.3 + i) : 0;
        const f = Math.min(down.k * (many - 1), many - 1) - breath;
        const one = Math.min(many - 2, Math.max(0, Math.floor(f)));
        const t = f - one;
        for (let j = 0; j < size; j++) want[j] = turns[(from + one) * size + j] * (1 - t) + turns[(from + one + 1) * size + j] * t;
        const share = Math.min(1, down.k * 6);
        mix(now, want, share);
        bones[0].position.lerp(nap.set(...([0, 1, 2].map((x) => moves.sleep!.place![one][x] * (1 - t) + moves.sleep!.place![one + 1][x] * t) as [number, number, number])), share);
      }
      for (let n = 0; n < bones.length; n++) bones[n].quaternion.fromArray(now, n * 4);
      const open = mimic(mouth, clock);
      if (open > 0.01) bones[m.jaw].quaternion.multiply(nod.setFromAxisAngle(m.jawAxis, -0.24 * open));
    },
  };
}

/** Someone for the game: a guard, or the agent. Real if loadPeople() has finished. */
export function makePerson(i: number, uniforms = UNIFORM, agent = false): Person {
  if (!models) return simplePerson(i, uniforms, agent);
  if (agent) return realPerson(models[3], i, 0x1d2127, true);
  // Every third guard has the same face, but then in another colour.
  return realPerson(models[i % 3], i, uniforms[(i + Math.floor(i / 3)) % uniforms.length], false);
}

// ---------------------------------------------------------------- simple people, made in code

let fabric: THREE.MeshStandardMaterial | null = null;

/** Everything on one joint becomes one piece with the colours painted in: a person takes some 12 drawing calls instead of 60. */
function bake(joint: THREE.Object3D, material: THREE.Material) {
  const parts: THREE.BufferGeometry[] = [];
  for (const o of [...joint.children]) {
    if (!(o as THREE.Mesh).isMesh) {
      bake(o, material);
      continue;
    }
    const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
    if (!m.material.isMeshStandardMaterial) continue;
    m.updateMatrix();
    const g = m.geometry.applyMatrix4(m.matrix);
    const { r, g: gr, b } = m.material.color;
    const n = g.attributes.position.count;
    g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, k) => [r, gr, b][k % 3]), 3));
    parts.push(g);
    m.removeFromParent();
    m.material.dispose();
  }
  if (!parts.length) return;
  const whole = new THREE.Mesh(mergeGeometries(parts), material);
  whole.castShadow = whole.receiveShadow = true;
  joint.add(whole);
}

function simplePerson(i: number, uniforms: number[], agent: boolean): Person {
  const mat = (color: number, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const skin = mat(SKIN[i % SKIN.length], 0.6);
  const cloth = mat(agent ? 0x1d2127 : uniforms[i % uniforms.length], 0.9);
  const dark = mat(0x14181e, 0.6);
  const vest = mat(agent ? 0x262b33 : 0x181f29, 0.75);
  const brass = mat(0xd8a640, 0.35, 0.8);
  const hair = mat([0x1a120c, 0x3a2614, 0x0d0d0f][i % 3], 0.9);
  const root = new THREE.Group();
  root.rotation.order = "YXZ";
  const down = { k: 0 };
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, s?: [number, number, number]) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    if (s) mesh.scale.set(...s);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const cap = (r: number, l: number) => new THREE.CapsuleGeometry(r, l, 6, 16);
  const ball = (r: number) => new THREE.SphereGeometry(r, 24, 18);
  const joint = (parent: THREE.Object3D, x: number, y: number, z = 0) => {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  };

  // Everyone faces -z, like the camera.
  const body = joint(root, 0, 0.98);
  add(body, cap(0.155, 0.1), cloth, 0, 0, 0, [1.12, 1, 0.8]); // hips
  add(body, cap(0.185, 0.27), cloth, 0, 0.32, 0, [1.12, 1, 0.74]); // chest
  add(body, cap(0.19, 0.2), vest, 0, 0.31, 0, [1.14, 1, 0.8]);
  add(body, new THREE.CylinderGeometry(0.183, 0.183, 0.05, 28), dark, 0, 0.09, 0, [1.08, 1, 0.8]); // belt
  add(body, new THREE.BoxGeometry(0.05, 0.036, 0.02), brass, 0, 0.09, -0.148);
  add(body, new THREE.TorusGeometry(0.068, 0.017, 10, 24), cloth, 0, 0.555, 0.004, [1, 0.9, 1]).rotation.x = Math.PI / 2 - 0.15; // collar
  if (agent) {
    add(body, new THREE.BoxGeometry(0.27, 0.34, 0.12), dark, 0, 0.32, 0.18); // rucksack
    for (const s of [-1, 1]) add(body, new THREE.BoxGeometry(0.035, 0.34, 0.016), dark, s * 0.1, 0.33, -0.155);
  } else {
    add(body, new THREE.BoxGeometry(0.06, 0.1, 0.04), dark, 0.2, 0.05, 0); // radio
    add(body, new THREE.CylinderGeometry(0.005, 0.005, 0.1, 6), dark, 0.215, 0.14, 0);
    add(body, new THREE.BoxGeometry(0.07, 0.06, 0.035), dark, -0.1, 0.33, -0.15);
    add(body, new THREE.BoxGeometry(0.07, 0.06, 0.035), dark, 0.1, 0.24, -0.155);
    add(body, new THREE.CylinderGeometry(0.026, 0.026, 0.012, 6), brass, 0.1, 0.41, -0.15).rotation.x = Math.PI / 2; // badge
    add(body, new THREE.BoxGeometry(0.24, 0.045, 0.012), mat(0xc9d1d8, 0.5), 0, 0.33, 0.158); // a pale strip across the back
    for (const s of [-1, 1]) add(body, new THREE.BoxGeometry(0.085, 0.014, 0.06), brass, s * 0.185, 0.535, 0).rotation.z = s * -0.35;
  }
  add(body, cap(0.056, 0.06), skin, 0, 0.6, 0.005); // neck

  const head = joint(body, 0, 0.75);
  add(head, ball(0.112), skin, 0, 0, 0, [0.88, 1.12, 1]);
  add(head, ball(0.075), skin, 0, -0.065, -0.03, [0.92, 0.8, 0.95]); // jaw
  add(head, ball(0.02), skin, 0, -0.012, -0.113, [0.8, 1.25, 1]); // nose
  for (const s of [-1, 1]) {
    add(head, ball(0.025), skin, s * 0.1, -0.005, 0.01, [0.45, 1, 0.8]); // ears
    add(head, ball(0.0155), mat(0xf4f1ea, 0.3), s * 0.036, 0.018, -0.096, [1.15, 0.8, 0.7]);
    add(head, ball(0.0085), dark, s * 0.036, 0.018, -0.107);
    add(head, new THREE.BoxGeometry(0.036, 0.007, 0.01), hair, s * 0.037, 0.042, -0.105).rotation.z = s * -0.12;
  }
  add(head, new THREE.BoxGeometry(0.044, 0.008, 0.01), mat(0x7a4038), 0, -0.06, -0.1); // mouth
  add(head, ball(0.114), hair, 0, 0.012, 0.014, [0.9, 1.06, 0.98]);
  add(head, new THREE.BoxGeometry(0.04, 0.006, 0.01), skin, 0, -0.068, -0.101); // lower lip
  if (!agent) {
  add(head, new THREE.CylinderGeometry(0.128, 0.111, 0.075, 28), cloth, 0, 0.105, 0.004); // cap
  add(head, new THREE.CylinderGeometry(0.113, 0.113, 0.026, 28), dark, 0, 0.068, 0.002);
  add(head, new THREE.CylinderGeometry(0.095, 0.105, 0.012, 24, 1, false, Math.PI / 2, Math.PI), dark, 0, 0.056, -0.075, [1, 1, 0.95]);
  add(head, new THREE.BoxGeometry(0.034, 0.034, 0.012), brass, 0, 0.108, -0.118);
  }

  const leg = (s: number) => {
    const hip = joint(root, s * 0.095, 0.93);
    add(hip, cap(0.076, 0.27), cloth, 0, -0.2);
    const knee = joint(hip, 0, -0.42);
    add(knee, cap(0.06, 0.26), cloth, 0, -0.17);
    add(knee, cap(0.066, 0.1), dark, 0, -0.32);
    add(knee, cap(0.055, 0.13), dark, 0, -0.445, -0.05).rotation.x = Math.PI / 2;
    return { hip, knee };
  };
  const arm = (s: number) => {
    const shoulder = joint(body, s * 0.245, 0.48);
    add(shoulder, ball(0.074), cloth);
    add(shoulder, cap(0.054, 0.2), cloth, 0, -0.14);
    const elbow = joint(shoulder, 0, -0.29);
    add(elbow, cap(0.045, 0.17), cloth, 0, -0.11);
    add(elbow, new THREE.CylinderGeometry(0.049, 0.047, 0.03, 16), dark, 0, -0.2); // cuff
    add(elbow, ball(0.04), agent ? dark : skin, 0, -0.25, 0, [0.6, 1.1, 1]);
    for (let f = 0; f < 4; f++) add(elbow, cap(0.0095, 0.045), agent ? dark : skin, s * -0.006, -0.302 + (f === 0 || f === 3 ? 0.007 : 0), -0.027 + f * 0.018).rotation.z = s * -0.12;
    add(elbow, cap(0.011, 0.035), agent ? dark : skin, s * -0.022, -0.258, -0.036).rotation.x = 0.6; // thumb
    shoulder.rotation.z = s * 0.09;
    return { shoulder, elbow };
  };
  const legs = [leg(-1), leg(1)];
  const arms = [arm(-1), arm(1)];
  const hand = joint(arms[0].elbow, 0, -0.3, -0.02);
  if (!agent) {
  const lampBody = add(arms[1].elbow, new THREE.CylinderGeometry(0.02, 0.026, 0.17, 16), dark, 0, -0.29, -0.05);
  lampBody.rotation.x = Math.PI / 2 - 0.15;
  const lens = add(arms[1].elbow, new THREE.CylinderGeometry(0.025, 0.025, 0.006, 16), new THREE.MeshBasicMaterial({ color: 0xfff2c9 }), 0, -0.28, -0.14);
  lens.rotation.x = Math.PI / 2;
  lens.castShadow = false;
  }
  fabric ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, bumpMap: weave(), bumpScale: 0.6 });
  bake(root, fabric);

  // Poses blend into each other: k goes to 1 while one is held.
  let k = 0;
  let last: Pose = "walk";
  return {
    root,
    head,
    hand,
    mouth: { open: 0, wide: 0, round: 0 }, // this one has painted lips
    down,
    walk(phase, amount, pose = "walk", clock = 0) {
      root.rotation.z = 1.5 * down.k ** 2;
      if (pose !== "walk") last = pose;
      k += ((pose === "walk" ? 0 : 1) - k) * 0.12;
      const s = Math.sin(phase);
      legs.forEach((l, k) => {
        const p = k ? s : -s;
        const c = Math.cos(phase) * (k ? 1 : -1);
        l.hip.rotation.x = p * 0.52 * amount;
        l.knee.rotation.x = -Math.max(0, 0.12 + c * 0.75) * amount;
      });
      arms[0].shoulder.rotation.x = s * 0.45 * amount;
      arms[0].elbow.rotation.x = 0.18 + 0.25 * amount;
      arms[1].shoulder.rotation.x = agent ? -s * 0.45 * amount : 0.35 - s * 0.08 * amount; // a guard holds the torch out
      arms[1].elbow.rotation.x = agent ? 0.18 + 0.25 * amount : 1.0;
      const beat = Math.sin(clock * 5.1) * 0.5 + Math.sin(clock * 3.3) * 0.5;
      const free = last === "show" ? [1.12, 0.62] : last === "point" ? [1.5, 0.08] : last === "hack" ? [0.75, 1.45] : [0.55 + beat * 0.16, 1.35 + beat * 0.3];
      arms[0].shoulder.rotation.x += (free[0] - arms[0].shoulder.rotation.x) * k;
      arms[0].elbow.rotation.x += (free[1] - arms[0].elbow.rotation.x) * k;
      arms[0].shoulder.rotation.z = -0.09 + (last === "talk" ? -0.16 : 0.22) * k;
      if (last !== "show" && k > 0.05) head.rotation.x = Math.sin(clock * 6.3) * 0.05 * k;
      body.position.y = 0.98 + Math.abs(Math.cos(phase)) * 0.025 * amount + Math.sin(clock * 1.7) * 0.003;
      body.rotation.y = s * 0.07 * amount;
    },
  };
}
