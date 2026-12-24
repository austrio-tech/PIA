// The rocket in the silo: every station that says GO turns one of its glowing outlines into the real part. At the end it flies.

import * as THREE from "three";
import type { RocketPart } from "./levels.ts";
import { glow } from "./textures.ts";

export const FLIGHT = 7.5; // seconds from ignition to out of sight
const IGNITION = 1.6;

type Piece = { real: THREE.Group; ghost: THREE.Group; k: number; on: boolean };

export class Rocket {
  readonly root = new THREE.Group();
  private pieces = new Map<RocketPart, Piece>();
  private names: THREE.Mesh[] = [];
  private flame = new THREE.Group();
  private fire = new THREE.PointLight(0xffa040, 0, 30, 1.4);
  private smoke: THREE.Sprite[] = [];
  private ghostLine = new THREE.LineBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.9, fog: false, toneMapped: false });
  private base: number;

  constructor(x: number, y: number, z: number, scene: THREE.Scene, solved: RocketPart[]) {
    this.base = y;
    this.root.position.set(x, y, z);
    scene.add(this.root);
    const std = (color: number, roughness = 0.45, metalness = 0.25) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
    const white = std(0xe9edf0), dark = std(0x23282e, 0.6), steel = std(0x9aa6b3, 0.35, 0.8), red = std(0xd5402b), orange = std(0xe07a2c);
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
    const flameMat = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    for (const [r, h, c, o] of [[0.85, 5.5, 0xff6a1a, 0.5], [0.55, 4, 0xffb040, 0.65], [0.3, 2.6, 0xffffff, 0.8]] as const) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(r, h, 28, 1, true), flameMat(c, o));
      f.rotation.x = Math.PI;
      f.position.y = -h / 2 + 0.1;
      this.flame.add(f);
    }
    this.flame.visible = false;
    this.root.add(this.flame);
    this.fire.position.y = -1.5;
    this.root.add(this.fire);
    const puff = glow();
    for (let i = 0; i < 46; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xc9b8a8, transparent: true, opacity: 0, depthWrite: false, fog: false }));
      s.visible = false;
      scene.add(s);
      this.smoke.push(s);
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

  /** The name, from top to bottom, on all four sides. */
  name(text: string) {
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
    const h = letters.length * 0.72;
    for (let i = 0; i < 4; i++) {
      const arc = 0.72;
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

  /** The flight, t seconds after ignition. */
  fly(t: number) {
    const up = Math.max(0, t - IGNITION);
    const rise = 0.75 * up * up + 0.12 * up ** 3;
    const shake = t < IGNITION + 1 ? 0.02 : 0.008;
    this.root.position.y = this.base + rise;
    this.root.position.x += (Math.random() - 0.5) * shake - (this.root.position.x - this.home.x) * 0.2;
    this.flame.visible = t > 0.3;
    const power = Math.min(1, t / IGNITION);
    this.flame.scale.set(1, power * (0.85 + Math.random() * 0.3), 1);
    this.fire.intensity = 150 * power * (0.8 + Math.random() * 0.4);
    this.smoke.forEach((s, i) => {
      const age = t - 0.4 - i * 0.07;
      s.visible = age > 0;
      if (age <= 0) return;
      const a = i * 2.4;
      const far = 1.2 + age * (0.7 + (i % 5) * 0.25);
      s.position.set(this.home.x + Math.cos(a) * far, this.base - 0.6 + age * (0.55 + (i % 4) * 0.3), this.home.z + Math.sin(a) * far);
      s.scale.setScalar(1.6 + age * 1.3);
      (s.material as THREE.SpriteMaterial).opacity = Math.max(0, 0.42 - age * 0.05);
    });
  }

  private get home() {
    return (this.spot ??= { x: this.root.position.x, z: this.root.position.z });
  }
  private spot?: { x: number; z: number };

  gone() {
    this.root.visible = false;
    for (const s of this.smoke) s.visible = false;
  }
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
