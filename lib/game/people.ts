// The guards: people built from smooth simple shapes, with a walk.

import * as THREE from "three";

const SKIN = [0xc68e64, 0x8d5a3a, 0xe0b08c, 0x6f4630, 0xb27b52, 0xd49c74];
const UNIFORM = [0x33476a, 0x41514a, 0x514158];

export type Person = { root: THREE.Group; head: THREE.Group; torch: THREE.Object3D; walk(phase: number, amount: number): void };

export function makeGuard(i: number, uniforms = UNIFORM): Person {
  const mat = (color: number, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const skin = mat(SKIN[i % SKIN.length], 0.6);
  const cloth = mat(uniforms[i % uniforms.length], 0.9);
  const dark = mat(0x14181e, 0.6);
  const vest = mat(0x181f29, 0.75);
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
  add(body, new THREE.BoxGeometry(0.06, 0.1, 0.04), dark, 0.2, 0.05, 0); // radio
  add(body, new THREE.BoxGeometry(0.07, 0.06, 0.035), dark, -0.1, 0.33, -0.15);
  add(body, new THREE.BoxGeometry(0.07, 0.06, 0.035), dark, 0.1, 0.24, -0.155);
  add(body, new THREE.CylinderGeometry(0.026, 0.026, 0.012, 6), brass, 0.1, 0.41, -0.15).rotation.x = Math.PI / 2; // badge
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
  add(head, new THREE.CylinderGeometry(0.128, 0.111, 0.075, 28), cloth, 0, 0.105, 0.004); // cap
  add(head, new THREE.CylinderGeometry(0.113, 0.113, 0.026, 28), dark, 0, 0.068, 0.002);
  add(head, new THREE.CylinderGeometry(0.095, 0.105, 0.012, 24, 1, false, Math.PI / 2, Math.PI), dark, 0, 0.056, -0.075, [1, 1, 0.95]);
  add(head, new THREE.BoxGeometry(0.034, 0.034, 0.012), brass, 0, 0.108, -0.118);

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
    add(elbow, ball(0.045), skin, 0, -0.255, 0, [0.8, 1.15, 0.95]);
    shoulder.rotation.z = s * 0.09;
    return { shoulder, elbow };
  };
  const legs = [leg(-1), leg(1)];
  const arms = [arm(-1), arm(1)];
  const lampBody = add(arms[1].elbow, new THREE.CylinderGeometry(0.02, 0.026, 0.17, 16), dark, 0, -0.29, -0.05);
  lampBody.rotation.x = Math.PI / 2 - 0.15;
  const lens = add(arms[1].elbow, new THREE.CylinderGeometry(0.025, 0.025, 0.006, 16), new THREE.MeshBasicMaterial({ color: 0xfff2c9 }), 0, -0.28, -0.14);
  lens.rotation.x = Math.PI / 2;
  lens.castShadow = false;

  return {
    root,
    head,
    torch: lens,
    walk(phase, amount) {
      const s = Math.sin(phase);
      legs.forEach((l, k) => {
        const p = k ? s : -s;
        const c = Math.cos(phase) * (k ? 1 : -1);
        l.hip.rotation.x = p * 0.52 * amount;
        l.knee.rotation.x = -Math.max(0, 0.12 + c * 0.75) * amount;
      });
      arms[0].shoulder.rotation.x = s * 0.45 * amount;
      arms[0].elbow.rotation.x = 0.18 + 0.25 * amount;
      arms[1].shoulder.rotation.x = 0.35 - s * 0.08 * amount; // holds the torch out
      arms[1].elbow.rotation.x = 1.0;
      body.position.y = 0.98 + Math.abs(Math.cos(phase)) * 0.025 * amount;
      body.rotation.y = s * 0.07 * amount;
    },
  };
}
