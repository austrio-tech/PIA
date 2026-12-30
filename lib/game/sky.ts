// Everything around and above the launch base, for the flight: the land and sea it stands on, towns, a layer of clouds, the
// air, the curve of the Earth and the sun coming up behind it, and stars. One picture from the ground to orbit, worked out
// for every pixel from where the eyes are, so nothing is ever swapped. The base itself is site.ts.

import * as THREE from "three";
import { type Outside, Site } from "./site.ts";
import { smoke } from "./textures.ts";

export const GROUND = 13; // metres above the floors: the silo's mouth
const R = 320000; // the Earth, shrunk like the height of the orbit (rocket.ts): it curves as much as it really does from up there
const CLOUDS = 1500;

export class Sky {
  readonly group = new THREE.Group();
  readonly site: Site;
  private sun = new THREE.DirectionalLight(0xffdfb8, 0);
  private far = new THREE.Group(); // goes with the eyes
  private puffs: THREE.Sprite[] = [];
  private floods: THREE.PointLight[] = [];
  private mist: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private uniforms = { sun: { value: new THREE.Vector3(1, 0, 0) }, home: { value: new THREE.Vector2() } };

  constructor(private x: number, private z: number, scene: THREE.Scene, hole: { w: number; d: number }, photos: Outside | null) {
    this.uniforms.home.value.set(x, z);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(4000, 32, 24), new THREE.ShaderMaterial({
      uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: "varying vec3 way; void main() { way = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform vec3 sun; uniform vec2 home; varying vec3 way;
        const float R = ${R}.0;
        float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
        float noise(vec2 x) { vec2 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
        const mat2 TURN = mat2(1.6, 1.2, -1.2, 1.6);
        float fbm(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p = TURN * p + 7.1; a *= 0.5; } return s; }
        /** How far a ray goes until it meets a ball of radius R + over, seen from h above it; negative: never. */
        float meet(float h, float y, float over) {
          float r = R + over, away = h - over, along = -y * (r + away), c = away * (2.0 * r + away), d = along * along - c;
          if (away < 0.0) return along + sqrt(d); // from below: always, on the way out
          return along > 0.0 && d > 0.0 ? c / (along + sqrt(d)) : -1.0;
        }
        /** Small things fade into their average before they are smaller than a pixel. */
        float keep(float size, float pixel) { return 1.0 - smoothstep(size * 0.25, size * 0.7, pixel); }

        void main() {
          vec3 ray = normalize(way);
          float h = max(cameraPosition.y - ${GROUND}.0, 0.6);
          vec2 eye = cameraPosition.xz - home;
          float along = -ray.y * (R + h);
          float high = along > 0.0 ? sqrt((R + h) * (R + h) - along * along) - R : h;
          float dawn = pow(max(0.0, dot(ray, sun)), 5.0), morning = smoothstep(-0.16, 0.06, sun.y);
          // The air: blue night, warm where the sun is about to rise. From up there only a thin line along the Earth.
          float air = exp(-max(0.0, high) / 1500.0), low = exp(-max(0.0, high) / 420.0) * exp(-max(0.0, ray.y) * 5.0 * exp(-h / 900.0));
          vec3 glow = mix(vec3(0.012, 0.028, 0.07), vec3(0.34, 0.12, 0.05), dawn * (0.25 + 0.75 * morning));
          vec3 c = glow * air * (0.3 + 0.7 * low) + (vec3(0.03, 0.05, 0.1) + vec3(0.55, 0.42, 0.34) * dawn * morning) * low * 0.7;
          float t = meet(h, ray.y, 0.0);
          if (t < 0.0) c += vec3(9.0, 7.0, 4.6) * smoothstep(0.9991, 0.9996, dot(ray, sun)) * smoothstep(-80.0, 60.0, high);
          else {
            vec2 p = eye + ray.xz * t;
            vec3 n = normalize(vec3(ray.x * t, R + h + ray.y * t, ray.z * t));
            float down = max(0.015, -dot(ray, n)), pixel = t * 0.0016 / down, out_ = length(p);
            // Land and sea. The base stands near the coast.
            float coast = clamp(0.25 - (p.x + 0.35 * p.y) / 9000.0, -0.2, 0.25) + (fbm(p / 38000.0 + 4.3) - 0.47) * 1.7 * smoothstep(1500.0, 32000.0, out_) + (noise(p / 700.0) - 0.5) * 0.07;
            float land = smoothstep(-0.006, 0.006, coast);
            float big = fbm(p / 9000.0 + 9.0), field = noise(floor(TURN * p / 420.0) + 0.5) * keep(420.0, pixel), grain = (noise(p / 26.0) - 0.5) * keep(26.0, pixel) + (noise(p / 170.0) - 0.5) * keep(170.0, pixel);
            vec3 earth = mix(vec3(0.06, 0.05, 0.034), vec3(0.03, 0.045, 0.022), smoothstep(0.35, 0.62, big)) * (0.8 + 0.4 * field + 0.6 * grain);
            vec3 sea = vec3(0.006, 0.014, 0.03);
            float day = smoothstep(-0.08, 0.3, dot(n, sun));
            c = mix(sea, earth, land) * (0.22 + 3.4 * day) * mix(vec3(0.8, 0.95, 1.25), vec3(1.15, 0.95, 0.75), day);
            c += vec3(0.5, 0.3, 0.16) * (1.0 - land) * pow(max(0.0, dot(reflect(ray, n), sun)), 30.0) * morning;
            c += vec3(0.035, 0.05, 0.06) * smoothstep(0.02, 0.0, abs(coast)) * keep(600.0, pixel) * 0.5; // surf
            // Towns: lit streets, that run together into one glow from far away.
            float town = smoothstep(0.6, 0.86, noise(p / 6100.0 + 2.7) * 0.6 + noise(TURN * p / 2100.0) * 0.4) * smoothstep(700.0, 2600.0, out_);
            vec2 bent = p + 260.0 * (vec2(noise(p / 640.0), noise(p / 640.0 + 40.0)) - 0.5), cell = bent / 44.0, id = floor(cell);
            vec2 spot = fract(cell) - 0.5 - 0.55 * (vec2(hash(id + 3.1), hash(id + 8.7)) - 0.5);
            float lamp = step(0.5, hash(id)) * (0.4 + 1.2 * hash(id + 5.5)) * exp(-dot(spot, spot) * 70.0) * keep(44.0, pixel) * 3.4 + 0.085 * (0.55 + 0.9 * noise(p / 330.0)) * (1.0 - keep(44.0, pixel));
            float street = (smoothstep(0.07, 0.02, abs(fract(bent.x / 540.0) - 0.5)) + smoothstep(0.07, 0.02, abs(fract(bent.y / 430.0) - 0.5))) * keep(430.0, pixel);
            vec3 lights = vec3(1.7, 1.0, 0.45) * town * (lamp + 0.05 * street);
            lights += vec3(1.5, 0.95, 0.5) * exp(-out_ * out_ / 42000.0) * smoothstep(5000.0, 12000.0, h) * 0.8; // the base itself
            c += lights * land * (1.0 - day) * (1.0 - day);
            float haze = 1.0 - exp(-min(t, 1800.0 / down) / 15000.0);
            c = mix(c, glow * 0.8 + vec3(0.02, 0.035, 0.07) + vec3(0.3, 0.2, 0.14) * day, haze * (0.85 - 0.25 * smoothstep(8000.0, 20000.0, h)));
            c += vec3(0.1, 0.24, 0.55) * pow(1.0 - min(1.0, -dot(ray, n)), 5.0) * (0.06 + 0.9 * day);
          }
          // One layer of clouds: from below, passing through, and from above.
          float s = meet(h, ray.y, ${CLOUDS}.0);
          if (s > 0.0 && (h > ${CLOUDS}.0 || t < 0.0)) {
            vec2 q = eye + ray.xz * s;
            float pixel = s * 0.0016 / max(0.03, abs(ray.y)), wide = noise(q / 21000.0 + 5.0);
            float body = fbm(q / 2300.0 + 1.7), puffy = smoothstep(0.4 + 0.24 * wide, 0.78, body + (noise(q / 160.0) - 0.5) * 0.1 * keep(160.0, pixel));
            vec3 m = normalize(vec3(ray.x * s, R + h + ray.y * s, ray.z * s));
            float day = smoothstep(-0.1, 0.22, dot(m, sun));
            float side = clamp((body - fbm(q / 2300.0 + 1.7 + sun.xz * 0.14)) * 4.0 + 0.5, 0.0, 1.0);
            vec3 white = mix(vec3(0.03, 0.04, 0.062), vec3(1.0, 0.72, 0.5) * (0.25 + 0.75 * side), day) + vec3(0.05, 0.035, 0.018) * exp(-dot(q, q) / 4e6) * (h < ${CLOUDS}.0 ? 1.0 : 0.3);
            c = mix(c, white, puffy * 0.82 * smoothstep(60.0, 700.0, s) * exp(-s / (h > ${CLOUDS}.0 ? 400000.0 : 22000.0)));
          }
          gl_FragColor = vec4(c + vec3(0.0015, 0.002, 0.004), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    dome.renderOrder = -2;
    dome.frustumCulled = false;
    const stars: number[] = [];
    for (let i = 0; i < 1500; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(3500);
      if (v.y > -900) stars.push(v.x, v.y, v.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(stars, 3));
    const points = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfdcff, size: 1.7, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.85, depthWrite: false }));
    points.renderOrder = -1.5;
    points.frustumCulled = false;
    this.stars = points;
    this.far.add(points, dome);
    this.group.add(this.far, this.sun, this.sun.target);

    this.site = new Site(hole, photos);
    this.site.root.position.set(x, GROUND, z);
    this.group.add(this.site.root);
    for (const [px, pz] of [[-16, -15], [16, -15], [16, 15], [-16, 15]]) {
      const l = new THREE.PointLight(0xffe7c0, 420, 70, 1.5);
      l.position.set(x + px, GROUND + 12, z + pz);
      this.floods.push(l); // hiding a light makes every material start over, a visible hitch: they only go dim
      this.group.add(l);
    }
    // Wisps the rocket flies past, so that one feels the speed.
    const puff = smoke();
    for (let i = 0; i < 34; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0x7f8da3, transparent: true, opacity: 0, depthWrite: false, fog: false, rotation: i }));
      const [a, d] = [i * 2.4, 90 + (i % 7) * 60];
      s.position.set(x + Math.cos(a) * d, GROUND + CLOUDS - 420 + i * 26, z + Math.sin(a) * d);
      s.scale.set(190 + (i % 5) * 50, 80 + (i % 4) * 26, 1);
      this.puffs.push(s);
      this.group.add(s);
    }
    this.mist = new THREE.Mesh(new THREE.SphereGeometry(45, 24, 16), new THREE.MeshBasicMaterial({ color: 0x3c4658, side: THREE.BackSide, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.mist.renderOrder = 1;
    this.group.add(this.mist);
    this.group.visible = false;
    scene.add(this.group);
  }
  private stars: THREE.Points;

  show(on: boolean) {
    this.group.visible = on;
  }

  /** height: of the rocket above the ground; share: 0 at lift-off, 1 in orbit. */
  step(height: number, share: number, eye: THREE.Vector3, clock: number) {
    const up = eye.y - GROUND;
    const morning = share * share * (3 - 2 * share);
    const dir = this.uniforms.sun.value.set(0.9, -0.3 + 0.31 * morning, -0.42).normalize();
    this.far.position.copy(eye);
    this.sun.intensity = 0.2 + 3.4 * morning ** 2;
    this.sun.position.copy(dir).setY(Math.max(0.25, dir.y)).multiplyScalar(100).add(new THREE.Vector3(this.x, height, this.z));
    this.sun.target.position.set(this.x, height, this.z);
    this.site.step(up, clock);
    for (const l of this.floods) l.intensity = 420 * Math.max(0, 1 - up / 3000);
    (this.stars.material as THREE.PointsMaterial).opacity = 0.35 + 0.5 * Math.min(1, up / 4000);
    this.mist.position.copy(eye);
    this.mist.material.opacity = 0.42 * Math.max(0, 1 - Math.abs(up - CLOUDS) / 260);
    this.mist.visible = this.mist.material.opacity > 0;
    for (const s of this.puffs) {
      const d = Math.abs(s.position.y - eye.y);
      s.visible = d < 900;
      (s.material as THREE.SpriteMaterial).opacity = 0.26 * Math.max(0, 1 - d / 900) * Math.min(1, d / 60);
    }
  }
}
