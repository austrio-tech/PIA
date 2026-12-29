// Shimmering air behind the rocket's engines (from the realism skill's HeatHazeEffect, one source).

import * as THREE from "three";
import { Effect, EffectAttribute } from "postprocessing";

export class HeatHaze extends Effect {
  readonly at = new THREE.Vector3();
  private v = new THREE.Vector3();

  constructor(private eye: THREE.PerspectiveCamera) {
    super("HeatHaze", /* glsl */ `
      uniform vec4 source;
      float hHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float hNoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hHash(i), hHash(i + vec2(1, 0)), f.x), mix(hHash(i + vec2(0, 1)), hHash(i + vec2(1, 1)), f.x), f.y) - 0.5; }
      void mainUv(inout vec2 uv) {
        if (source.z <= 0.0) return;
        vec2 d = (uv - source.xy) * vec2(aspect, 1.0) / source.z;
        vec2 q = d * 5.0 - vec2(0.0, time * 4.0);
        uv += vec2(hNoise(q) + 0.5 * hNoise(q * 2.3), hNoise(q + 31.7)) * exp(-dot(d, d) * 1.6) * min(source.z * 8.0, 1.5) * 0.006;
      }`, { attributes: EffectAttribute.NONE, uniforms: new Map([["source", new THREE.Uniform(new THREE.Vector4())]]) });
  }

  override update() {
    const out = this.uniforms.get("source")!.value as THREE.Vector4;
    const z = -this.v.copy(this.at).applyMatrix4(this.eye.matrixWorldInverse).z;
    out.z = 0;
    if (z <= this.eye.near) return;
    this.v.copy(this.at).project(this.eye);
    out.set(this.v.x * 0.5 + 0.5, this.v.y * 0.5 + 0.5, (2.4 * this.eye.projectionMatrix.elements[5]) / z / 2, z);
  }
}
