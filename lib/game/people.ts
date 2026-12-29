// The people: guards, and the agent when a camera watches them. Smooth shapes on joints, with a walk and a few poses.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { weave } from "./textures.ts";

const SKIN = [0xc68e64, 0x8d5a3a, 0xe0b08c, 0x6f4630, 0xb27b52, 0xd49c74];
const UNIFORM = [0x33476a, 0x41514a, 0x514158];

export type Pose = "walk" | "talk" | "show" | "point";
export type Person = {
  root: THREE.Group; head: THREE.Group; hand: THREE.Group; // hand: the left one, free to hold a card
  walk(phase: number, amount: number, pose?: Pose, clock?: number): void;
};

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

export function makePerson(i: number, uniforms = UNIFORM, agent = false): Person {
  const mat = (color: number, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const skin = mat(SKIN[i % SKIN.length], 0.6);
  const cloth = mat(agent ? 0x1d2127 : uniforms[i % uniforms.length], 0.9);
  const dark = mat(0x14181e, 0.6);
  const vest = mat(agent ? 0x262b33 : 0x181f29, 0.75);
  const brass = mat(0xd8a640, 0.35, 0.8);
  const hair = mat([0x1a120c, 0x3a2614, 0x0d0d0f][i % 3], 0.9);
  const root = new THREE.Group();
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
    walk(phase, amount, pose = "walk", clock = 0) {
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
      const free = last === "show" ? [1.12, 0.62] : last === "point" ? [1.5, 0.08] : [0.55 + beat * 0.16, 1.35 + beat * 0.3];
      arms[0].shoulder.rotation.x += (free[0] - arms[0].shoulder.rotation.x) * k;
      arms[0].elbow.rotation.x += (free[1] - arms[0].elbow.rotation.x) * k;
      arms[0].shoulder.rotation.z = -0.09 + (last === "talk" ? -0.16 : 0.22) * k;
      if (last !== "show" && k > 0.05) head.rotation.x = Math.sin(clock * 6.3) * 0.05 * k;
      body.position.y = 0.98 + Math.abs(Math.cos(phase)) * 0.025 * amount + Math.sin(clock * 1.7) * 0.003;
      body.rotation.y = s * 0.07 * amount;
    },
  };
}
