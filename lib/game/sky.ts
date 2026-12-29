// The world outside the launch complex, for the flight: the ground around the silo, clouds, the curve of the Earth at the
// end of the night, and stars. It is only there while the rocket flies.

import * as THREE from "three";
import { smoke } from "./textures.ts";

export const GROUND = 13; // metres above the floors: the silo's mouth
const R = 900;
export const SUN = new THREE.Vector3(0.93, 0.13, -0.35).normalize();

const NOISE = /* glsl */ `
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = p * 2.03 + 7.1; a *= 0.5; } return s; }`;

export class Sky {
  readonly group = new THREE.Group();
  private sun = new THREE.DirectionalLight(0xffdfb8, 0);
  private clouds: THREE.Sprite[] = [];
  private site = new THREE.Group();
  private floods: THREE.PointLight[] = [];
  private mist: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private uniforms: { height: { value: number }; sun: { value: THREE.Vector3 }; mid: { value: THREE.Vector3 }; hole: { value: THREE.Vector4 } };

  constructor(private x: number, private z: number, private scene: THREE.Scene, hole: { w: number; d: number }) {
    const middle = new THREE.Vector3(x, GROUND - R, z);
    this.uniforms = { height: { value: 0 }, sun: { value: SUN }, mid: { value: middle }, hole: { value: new THREE.Vector4(x, z, hole.w / 2, hole.d / 2) } };
    const shader = (vertex: string, fragment: string, more: THREE.ShaderMaterialParameters = {}) =>
      new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: `varying vec3 vWorld; void main() { vWorld = (modelMatrix * vec4(position, 1.0)).xyz; ${vertex} gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0); }`, fragmentShader: `uniform vec3 sun, mid; uniform vec4 hole; uniform float height; varying vec3 vWorld; ${NOISE} ${fragment}\n`, fog: false, ...more });

    // The sky: black above, and along the edge of the Earth the thin band of air, warm where the sun is about to rise.
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 24), shader("", `void main() {
      vec3 ray = normalize(vWorld - cameraPosition), from = cameraPosition - mid;
      float along = -dot(from, ray), high = along > 0.0 ? sqrt(max(0.0, dot(from, from) - along * along)) - ${R}.0 : length(from) - ${R}.0;
      float air = exp(-max(0.0, high) / 17.0), dawn = pow(max(0.0, dot(ray, sun)), 6.0);
      vec3 c = mix(vec3(0.03, 0.08, 0.2), vec3(0.75, 0.24, 0.08), dawn) * air * 0.5 + vec3(0.1, 0.17, 0.34) * exp(-max(0.0, high) / 5.0) * (0.15 + 0.7 * dawn);
      c += vec3(9.0, 7.0, 4.6) * smoothstep(0.9993, 0.9997, dot(ray, sun)) * smoothstep(-2.0, 1.0, high);
      gl_FragColor = vec4(c + vec3(0.002, 0.003, 0.006), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`, { side: THREE.BackSide, depthWrite: false }));
    dome.renderOrder = -2;
    dome.position.set(x, 0, z);

    const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 256, 160), shader("", `void main() {
      if (height < 85.0 && abs(vWorld.x - hole.x) < hole.z && abs(vWorld.z - hole.y) < hole.w && vWorld.y > mid.y) discard; // the silo
      vec3 n = normalize(vWorld - mid), p = n * 9.0 + 3.7;
      float land = smoothstep(0.47, 0.52, fbm(p)), day = smoothstep(-0.12, 0.35, dot(n, sun));
      float rough = fbm(n * 90.0);
      vec3 ground = mix(vec3(0.012, 0.03, 0.06), mix(vec3(0.06, 0.055, 0.04), vec3(0.1, 0.085, 0.06), rough), land);
      vec3 c = ground * (0.35 + 2.6 * day);
      float towns = smoothstep(0.56, 0.72, fbm(n * 34.0 + 11.0)) * land;
      float dots = smoothstep(0.68, 0.86, noise(n * 900.0)) * smoothstep(0.3, 0.6, noise(n * 260.0));
      c += vec3(1.7, 1.0, 0.45) * towns * dots * (1.0 - day) * 1.6;
      float cover = smoothstep(0.5, 0.78, fbm(n * 26.0 + vec3(2.0, 9.0, 4.0))) * smoothstep(30.0, 130.0, height);
      c = mix(c, vec3(0.14, 0.18, 0.26) + vec3(0.9, 0.62, 0.42) * day, cover * 0.75);
      float edge = 1.0 - max(0.0, dot(n, normalize(cameraPosition - vWorld)));
      c += vec3(0.12, 0.27, 0.6) * pow(edge, 4.0) * (0.35 + day);
      gl_FragColor = vec4(c, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}`));
    earth.position.copy(middle);
    earth.position.y -= 0.15;

    const stars: number[] = [];
    for (let i = 0; i < 1500; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(3500);
      stars.push(v.x + x, v.y, v.z + z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(stars, 3));
    const points = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfdcff, size: 1.7, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
    points.renderOrder = -1;
    this.group.add(dome, points, earth, this.sun, this.sun.target);

    this.build(hole);
    const puff = smoke();
    for (let i = 0; i < 46; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0x8fa0ba, transparent: true, opacity: 0.34, depthWrite: false, fog: false, rotation: i }));
      const [a, d] = [i * 2.4, 14 + (i % 9) * 11];
      s.position.set(x + Math.cos(a) * d, GROUND + 62 + ((i * 7) % 30), z + Math.sin(a) * d);
      s.scale.set(34 + (i % 5) * 9, 15 + (i % 4) * 5, 1);
      this.clouds.push(s);
      this.group.add(s);
    }
    // Inside the clouds there is nothing but grey: that is where the launch site is swapped for the Earth.
    this.mist = new THREE.Mesh(new THREE.SphereGeometry(45, 24, 16), new THREE.MeshBasicMaterial({ color: 0x3c4658, side: THREE.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.mist.renderOrder = 1;
    this.group.add(this.mist);
    this.group.visible = false;
    scene.add(this.group);
  }

  /** The launch site from above: concrete, roads, lit buildings, floodlights. */
  private build(hole: { w: number; d: number }) {
    const size = 260;
    const c = document.createElement("canvas");
    c.width = c.height = 2048;
    const g = c.getContext("2d")!;
    const k = 2048 / size;
    const at = (m: number) => 1024 + m * k;
    const back = g.createRadialGradient(1024, 1024, 100, 1024, 1024, 1024);
    back.addColorStop(0, "rgba(34,32,28,1)");
    back.addColorStop(0.7, "rgba(24,23,20,1)");
    back.addColorStop(1, "rgba(20,19,17,0)");
    g.fillStyle = back;
    g.fillRect(0, 0, 2048, 2048);
    for (let i = 0; i < 9000; i++) {
      g.fillStyle = `rgba(${Math.random() > 0.5 ? "120,105,80" : "0,0,0"},${Math.random() * 0.09})`;
      g.beginPath();
      g.arc(1024 + (Math.random() - 0.5) * 1700, 1024 + (Math.random() - 0.5) * 1700, 2 + Math.random() * 14, 0, 7);
      g.fill();
    }
    g.strokeStyle = "#3b3e42";
    g.lineWidth = 7 * k;
    for (const [a, b] of [[-118, 0], [118, 0], [0, 118], [0, -118]]) {
      g.beginPath();
      g.moveTo(1024, 1024);
      g.lineTo(at(a), at(b));
      g.stroke();
    }
    g.fillStyle = "#50555a";
    g.fillRect(at(-22), at(-20), 44 * k, 40 * k);
    g.strokeStyle = "#d9a02b";
    g.lineWidth = 0.7 * k;
    g.strokeRect(at(-hole.w / 2 - 2), at(-hole.d / 2 - 2), (hole.w + 4) * k, (hole.d + 4) * k);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const s = size / 2;
    const plate = new THREE.Shape([[-s, -s], [s, -s], [s, s], [-s, s]].map(([a, b]) => new THREE.Vector2(a, b)));
    plate.holes.push(new THREE.Path([[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => new THREE.Vector2((a * hole.w) / 2, (b * hole.d) / 2))));
    const flat = new THREE.ShapeGeometry(plate);
    const uv = flat.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / size + 0.5, uv.getY(i) / size + 0.5);
    const ground = new THREE.Mesh(flat, new THREE.MeshStandardMaterial({ map, roughness: 0.95, fog: false }));
    ground.rotation.x = -Math.PI / 2;
    this.site.add(ground);
    const walls = new THREE.MeshStandardMaterial({ color: 0x59606a, roughness: 0.8, fog: false });
    const lit = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.8, 0.95), fog: false });
    const [boxes, windows]: THREE.Matrix4[][] = [[], []];
    const m = (w: number, h: number, d: number, px: number, py: number, pz: number) => new THREE.Matrix4().makeScale(w, h, d).setPosition(px, py, pz);
    for (let i = 0; i < 34; i++) {
      const [a, d] = [i * 2.4, 40 + ((i * 13) % 62)];
      const [px, pz] = [Math.cos(a) * d, Math.sin(a) * d];
      if (Math.min(Math.abs(px), Math.abs(pz)) < 9 || (px < 0 && pz > -6)) continue; // roads, and the ground camera's view
      const [w, h, dd] = [7 + (i % 4) * 3, 3 + (i % 5) * 1.6, 6 + (i % 3) * 3];
      boxes.push(m(w, h, dd, px, h / 2, pz));
      for (let n = 0; n < 3; n++) windows.push(m(w * 0.18, 0.5, dd + 0.1, px + (n - 1) * w * 0.3, h * 0.6, pz));
    }
    for (const [px, pz] of [[-20, -18], [20, -18], [20, 18], [-20, 18]]) {
      boxes.push(m(0.3, 11, 0.3, px, 5.5, pz));
      windows.push(m(1.6, 0.8, 1.6, px, 11, pz));
      const l = new THREE.PointLight(0xffe7c0, 320, 46, 1.6);
      l.position.set(this.x + px * 0.8, GROUND + 9.5, this.z + pz * 0.8);
      this.floods.push(l); // not in the site: hiding a light makes every material start over, a visible hitch
      this.group.add(l);
    }
    for (const [mat, list] of [[walls, boxes], [lit, windows]] as const) {
      const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, list.length);
      list.forEach((x, i) => mesh.setMatrixAt(i, x));
      this.site.add(mesh);
    }
    this.site.position.set(this.x, GROUND, this.z);
    this.group.add(this.site);
  }

  show(on: boolean) {
    this.group.visible = on;
  }

  /** height: of the rocket above the ground; share: 0 at lift-off, 1 in orbit. */
  step(height: number, share: number, eye: THREE.Vector3) {
    this.uniforms.height.value = height;
    this.sun.intensity = 0.25 + 3.4 * share;
    this.sun.position.copy(SUN).multiplyScalar(100).add(new THREE.Vector3(this.x, height, this.z));
    this.sun.target.position.set(this.x, height, this.z);
    const up = eye.y - GROUND;
    this.site.visible = up < 72;
    for (const l of this.floods) l.intensity = up < 72 ? 320 : 0;
    this.mist.position.copy(eye);
    this.mist.material.opacity = Math.max(0, Math.min(1, 1.6 - Math.abs(up - 72) / 14));
    this.mist.visible = this.mist.material.opacity > 0;
    for (const c of this.clouds) {
      const near = Math.abs(c.position.y - GROUND - height);
      (c.material as THREE.SpriteMaterial).opacity = 0.34 * Math.min(1, 0.35 + near / 30) * (height > 260 ? Math.max(0, 1 - (height - 260) / 80) : 1);
    }
  }
}
