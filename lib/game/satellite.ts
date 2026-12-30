// What the rocket carries under its nose: a satellite. In orbit the nose opens, the satellite slides out, and its solar wings unfold.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { glow } from "./textures.ts";

const OPEN = 0.8, OUT = 2.2, WINGS = 9.5, DISH = 13; // seconds after the engine stops
const LISTEN = 14.2; // the dish swings round and stops dead: it has heard something
export const KNOCK = 15; // and from now on somebody is sending
const FACE = -1.08; // turned so that the orbit camera (films.ts) sees the nose part to the sides and the wings from the front
const LAMP = [0.2, 0.42, 0.37] as const;
const MAST = 0.42; // what carries the dish clear of the body
const PANELS = 4, WIDE = 0.78, TALL = 1.05;
const ease = (k: number) => ((k = Math.max(0, Math.min(1, k))), k * k * (3 - 2 * k));

function cells() {
  const c = document.createElement("canvas");
  [c.width, c.height] = [256, 344];
  const g = c.getContext("2d")!;
  g.fillStyle = "#c9ccd2";
  g.fillRect(0, 0, 256, 344);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 6; x++) {
      const [px, py] = [5 + x * 41.3, 5 + y * 42];
      const blue = g.createLinearGradient(px, py, px + 40, py + 40);
      blue.addColorStop(0, "#1d3f8f");
      blue.addColorStop(1, (x + y) % 3 ? "#0d2050" : "#132c69");
      g.fillStyle = blue;
      g.fillRect(px, py, 39, 39.5);
      g.fillStyle = "rgba(190,205,235,.35)";
      for (let i = 1; i < 4; i++) g.fillRect(px, py + i * 10, 39, 1);
    }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Crumpled gold foil. */
function foil() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 420; i++) {
    const [x, y, s] = [Math.random() * 256, Math.random() * 256, 8 + Math.random() * 34];
    g.fillStyle = `rgba(${Math.random() > 0.5 ? "255,255,255" : "0,0,0"},${0.05 + Math.random() * 0.13})`;
    g.beginPath();
    for (let k = 0; k < 3; k++) g.lineTo(x + (Math.random() - 0.5) * s, y + (Math.random() - 0.5) * s);
    g.fill();
  }
  return new THREE.CanvasTexture(c);
}

export class Satellite {
  readonly root = new THREE.Group();
  private halves: THREE.Group[] = [];
  private body = new THREE.Group();
  private hinges: { g: THREE.Group; shut: number; n: number }[] = [];
  private dish = new THREE.Group();
  private mast: THREE.Mesh;
  private lamp = new THREE.MeshBasicMaterial({ color: 0xff4040 });

  private spark = new THREE.SpriteMaterial({ map: glow(), transparent: true, opacity: 0, depthWrite: false, depthTest: false, fog: false, blending: THREE.AdditiveBlending });

  /** In the rocket's own measures: the nose stands on y 10.45. */
  constructor(nose: THREE.Material, steel: THREE.Material) {
    this.root.visible = false;
    const shell = (nose as THREE.MeshStandardMaterial).clone();
    shell.side = THREE.DoubleSide;
    const nosecone = new THREE.Group();
    nosecone.rotation.y = FACE;
    this.root.add(nosecone);
    for (const s of [0, 1]) {
      const g = new THREE.Group();
      g.position.set(0, 10.45, 0);
      const half = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.86, 1.9, 28, 1, true, s * Math.PI, Math.PI), shell);
      half.position.y = 0.95;
      g.add(half);
      if (!s) {
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.035, 1.1, 12), steel);
        mast.position.y = 2.4;
        g.add(mast);
      }
      this.halves.push(g);
      nosecone.add(g);
    }

    const gold = new THREE.MeshStandardMaterial({ color: 0xe0a03a, metalness: 0.85, roughness: 0.34, bumpMap: foil(), bumpScale: 5, emissive: 0x5a3206, emissiveIntensity: 0.35 });
    const grey = new THREE.MeshStandardMaterial({ color: 0xb8c0c8, metalness: 0.6, roughness: 0.4, side: THREE.DoubleSide });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.body) => {
      const mesh = new THREE.Mesh(g, m);
      parent.add(mesh);
      return mesh;
    };
    add(new THREE.BoxGeometry(0.66, 1.05, 0.66), gold);
    add(mergeGeometries([
      new THREE.BoxGeometry(0.72, 0.05, 0.72).translate(0, 0.54, 0), new THREE.BoxGeometry(0.72, 0.05, 0.72).translate(0, -0.54, 0),
      new THREE.BoxGeometry(0.3, 0.34, 0.04).translate(0, 0.15, 0.35), new THREE.CylinderGeometry(0.09, 0.2, 0.24, 20, 1, true).translate(0, -0.68, 0),
      new THREE.CylinderGeometry(0.1, 0.1, 0.16, 18).rotateX(Math.PI / 2).translate(0, -0.25, 0.38),
    ]), grey);
    const cell = new THREE.MeshStandardMaterial({ map: cells(), metalness: 0.35, roughness: 0.3, emissive: 0x0a1a44, emissiveIntensity: 0.5 });
    const back = new THREE.MeshStandardMaterial({ color: 0x8d8f94, roughness: 0.7 });
    for (const s of [-1, 1]) {
      let on: THREE.Object3D = this.body;
      for (let n = 0; n < PANELS; n++) {
        const g = new THREE.Group();
        g.position.x = n ? s * WIDE : s * 0.36;
        on.add(g);
        // Shut, the panels lie on top of each other along the body's side, like a paper fan.
        this.hinges.push({ g, n, shut: n ? (n % 2 ? 1 : -1) * s * (Math.PI - 0.06) : -s * (Math.PI / 2) });
        add(new THREE.PlaneGeometry(WIDE - 0.05, TALL).translate((s * WIDE) / 2, 0, 0.012), cell, g);
        add(new THREE.PlaneGeometry(WIDE - 0.05, TALL).rotateY(Math.PI).translate((s * WIDE) / 2, 0, -0.012), back, g);
        add(new THREE.CylinderGeometry(0.018, 0.018, TALL, 8), grey, g);
        on = g;
      }
    }
    const bowl = add(new THREE.SphereGeometry(0.5, 32, 12, 0, Math.PI * 2, 0, 0.95), grey, this.dish);
    bowl.rotation.x = Math.PI;
    bowl.position.y = 0.52;
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.42, 8).translate(0, 0.24, 0), grey, this.dish);
    add(new THREE.SphereGeometry(0.035, 12, 8).translate(0, 0.45, 0), gold, this.dish);
    this.dish.position.y = 0.56;
    this.body.add(this.dish);
    this.mast = add(new THREE.CylinderGeometry(0.03, 0.03, 1, 10).translate(0, 0.5, 0), grey);
    this.mast.position.y = 0.56;
    add(new THREE.SphereGeometry(0.035, 12, 8).translate(...LAMP), this.lamp); // on the side the orbit camera sees
    const halo = new THREE.Sprite(this.spark);
    halo.position.set(...LAMP);
    halo.scale.setScalar(0.9);
    this.body.add(halo);
    this.root.add(this.body);
    this.step(0);
  }

  get centre() {
    return this.body.getWorldPosition(new THREE.Vector3());
  }

  /** t: seconds since the engine stopped. Returns what has just happened, for the words on the page. */
  step(t: number): "" | "satellite" | "wings" {
    this.root.visible = t > 0;
    const open = ease((t - OPEN) / 1.8);
    const gone = Math.max(0, t - OPEN - 0.9);
    this.halves.forEach((h, i) => {
      const s = i ? -1 : 1; // the first half is the one on +x
      h.rotation.z = -s * (0.95 * open + gone * 0.07);
      h.position.set(s * (0.25 * open + gone * 0.9), 10.45 - gone * gone * 0.12, 0); // out of the way, and behind
      h.visible = t < 22;
    });
    const out = ease((t - OUT) / 4.2);
    this.body.position.y = 11.02 + out * 3.6 + Math.max(0, t - OUT - 4) * 0.08;
    this.body.rotation.y = FACE - 0.5 + 0.3 * ease((t - OUT - 1) / 6);
    this.body.scale.setScalar(0.62 + 0.38 * out);
    for (const h of this.hinges) h.g.rotation.y = h.shut * (1 - ease((t - WINGS - h.n * 0.5) / 1.3));
    const up = ease((t - DISH) / 1);
    this.dish.scale.setScalar(Math.max(0.05, up));
    this.mast.scale.y = Math.max(0.01, up * MAST);
    this.dish.position.y = 0.56 + up * MAST;
    const swing = Math.max(0, Math.min(1, (t - LISTEN) / 0.9));
    this.dish.rotation.set(0.25 * swing ** 2, 0, -0.7 * swing ** 2); // faster and faster, and then not at all
    if (t > KNOCK) this.lamp.color.setRGB(6, 2.6, 0.25).multiplyScalar((t * 4) % 1 < 0.5 ? 1 : 0.02);
    else this.lamp.color.set(t > DISH ? (t % 1 < 0.5 ? 0x5dffa0 : 0x0b2a18) : 0xff4040);
    this.spark.color.copy(this.lamp.color);
    this.spark.opacity = t > DISH ? (t > KNOCK ? 0.8 : 0.35) : 0;
    return t > WINGS + 0.4 ? "wings" : t > OUT + 0.5 ? "satellite" : "";
  }
}
