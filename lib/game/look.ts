// How the picture is finished: glow around bright things, soft shadow in the corners, smooth edges, film colours. Three
// qualities: "low" draws straight to the screen, for slow PCs.

import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { BloomEffect, EffectComposer, EffectPass, NoiseEffect, BlendFunction, RenderPass, SMAAEffect, SMAAPreset, ToneMappingEffect, ToneMappingMode, VignetteEffect } from "postprocessing";
import { N8AOPostPass } from "n8ao";
import { HeatHaze } from "./haze.ts";
import { Goggles } from "./night.ts";

export type Quality = "low" | "medium" | "high";
export const QUALITIES: Quality[] = ["low", "medium", "high"];
const SHARP = { low: 0.85, medium: 0.85, high: 1.75 }; // the most screen pixels per page pixel

export class Finish {
  private composer: EffectComposer | null = null;
  readonly haze: HeatHaze;
  private room: THREE.Texture;
  private hazePass: EffectPass | null = null;
  private size: [number, number] = [1, 1];
  private goggles: Goggles | null = null;
  private dark = false;
  quality: Quality = "low";

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    const room = new THREE.PMREMGenerator(renderer);
    this.room = room.fromScene(new RoomEnvironment(), 0.04).texture; // what steel, paint and glass reflect
    scene.environmentIntensity = 0.32;
    room.dispose();
    renderer.info.autoReset = false; // counts every pass of a picture, not only the last
    this.haze = new HeatHaze(camera);
  }

  set(quality: Quality) {
    this.quality = quality;
    this.scene.environment = quality === "low" ? null : this.room;
    this.composer?.dispose();
    this.composer = null;
    this.hazePass = this.goggles = null;
    const { renderer, scene, camera } = this;
    renderer.toneMapping = quality === "low" ? THREE.CustomToneMapping : THREE.NoToneMapping;
    if (quality !== "low") {
      const c = (this.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType }));
      c.addPass(new RenderPass(scene, camera));
      if (quality === "high") {
        const ao = new N8AOPostPass(scene, camera);
        Object.assign(ao.configuration, { aoRadius: 0.9, distanceFalloff: 0.6, intensity: 2.6, halfRes: true, depthAwareUpsampling: true });
        ao.setQualityMode("Low");
        c.addPass(ao);
      }
      this.hazePass = new EffectPass(camera, this.haze);
      this.hazePass.enabled = false;
      c.addPass(this.hazePass);
      const grain = new NoiseEffect({ blendFunction: BlendFunction.SOFT_LIGHT });
      grain.blendMode.opacity.value = 0.05;
      c.addPass(new EffectPass(camera,
        new BloomEffect({ mipmapBlur: true, intensity: 0.75, luminanceThreshold: 1.25, luminanceSmoothing: 0.2, radius: 0.7 }),
        new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), (this.goggles = new Goggles()),
        new SMAAEffect({ preset: quality === "high" ? SMAAPreset.HIGH : SMAAPreset.LOW }), grain, new VignetteEffect({ darkness: 0.42, offset: 0.3 })));
    }
    this.night(this.dark);
    this.resize(...this.size);
  }

  /** The night vision goggles, on or off (night.ts). */
  night(on: boolean) {
    this.dark = on;
    if (this.goggles) this.goggles.on = on;
    this.renderer.toneMappingExposure = Math.abs(this.renderer.toneMappingExposure) * (on && this.quality === "low" ? -1 : 1);
  }

  resize(w: number, h: number) {
    this.size = [w, h];
    this.renderer.setPixelRatio(this.quality !== "high" ? Math.min(1, devicePixelRatio) * SHARP[this.quality] : Math.min(devicePixelRatio, SHARP.high));
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h, false);
  }

  /** Builds the shaders of everything in the scene, seen or not, as it is lit right now. The browser does it on the side; this resolves when all are done. */
  async compile() {
    const { renderer } = this;
    renderer.setRenderTarget(this.composer?.inputBuffer ?? null); // a shader also depends on what it draws to
    renderer.compile(this.scene, this.camera);
    renderer.setRenderTarget(null);
    const programs = (renderer.info.programs ?? []) as unknown as { isReady(): boolean }[];
    for (let ms = 0; ms < 30000 && !programs.every((p) => p.isReady()); ms += 30) await new Promise((r) => setTimeout(r, 30));
  }

  /** Shimmering air: only while engines burn. */
  hot(on: boolean) {
    if (this.hazePass) this.hazePass.enabled = on;
  }

  render(dt: number) {
    this.renderer.info.reset();
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.composer?.dispose();
    this.room.dispose();
  }
}
