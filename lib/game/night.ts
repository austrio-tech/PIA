// Night vision. PIA cuts the building's lights before the agent goes in, so the guards need their torches and the agent wears
// goggles: they turn the little light there is into bright green. Two ways to do the same: an effect for medium and high, and for
// "low", which has no effects, the browser's own last colour step.

import * as THREE from "three";
import { Effect, EffectAttribute } from "postprocessing";

const GREEN = /* glsl */ `
  /** From how much light there is to the colour on the tube: black, deep green, bright green, nearly white. */
  vec3 phosphor(float light) {
    float v = 1.0 - exp(-light);
    return vec3(0.16, 1.0, 0.3) * v * (0.25 + 0.75 * v) + vec3(0.62, 0.3, 0.55) * smoothstep(0.72, 1.0, v);
  }`;
const GAIN = 15;

// A minus in front of the exposure means: goggles on. That way "low" never needs other shaders when they go on or off.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace(
  "vec3 CustomToneMapping( vec3 color ) { return color; }",
  `${GREEN}
  vec3 CustomToneMapping( vec3 color ) {
    if (toneMappingExposure > 0.0) return ACESFilmicToneMapping(color);
    return phosphor(dot(color, vec3(0.35, 0.5, 0.15)) * ${GAIN.toFixed(1)});
  }`,
);

/** Comes after the tone mapping, but works with the light from before it: goggles see what is too dark for the eye. */
export class Goggles extends Effect {
  constructor() {
    super("Goggles", /* glsl */ `
      uniform float on;
      ${GREEN}
      float gHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
        outputColor = inputColor;
        if (on < 0.5) return;
        const vec3 eye = vec3(0.35, 0.5, 0.15);
        float raw = dot(min(texture2D(inputBuffer, uv).rgb, vec3(6.0)), eye);
        float light = raw * ${GAIN.toFixed(1)} + dot(inputColor.rgb, eye) * 0.5; // the second part brings the glow around lamps
        vec2 dot2 = floor(uv * resolution * 0.6);
        float snow = gHash(dot2 + floor(time * 24.0) * 17.31) - 0.5;
        light += snow * (0.05 + 0.13 * light) / (1.0 + light);
        outputColor = vec4(phosphor(max(light, 0.0)), 1.0);
      }`, { attributes: EffectAttribute.NONE, uniforms: new Map([["on", new THREE.Uniform(0)]]) });
  }

  set on(yes: boolean) {
    this.uniforms.get("on")!.value = yes ? 1 : 0;
  }
}
