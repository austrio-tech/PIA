// Every surface in the game: painted here on a canvas, with the grain of real photographed walls, floors, steel and wood
// (public/game/look, CC0) worked in once those have loaded. Without them the painted ones alone still do.

import * as THREE from "three";

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

export function toTexture(c: HTMLCanvasElement, color = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function grain(g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = Math.random() > 0.5 ? `rgba(255,255,255,${Math.random() * a})` : `rgba(0,0,0,${Math.random() * a * 1.6})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

export type Look = Record<"wall" | "floor" | "steel" | "wood", { color: HTMLImageElement; normal: THREE.Texture; rough: THREE.Texture }>;

/** The photographed surfaces. null when one didn't arrive: the game then uses the painted ones only. */
export async function loadLook(): Promise<Look | null> {
  const [images, maps] = [new THREE.ImageLoader(), new THREE.TextureLoader()];
  const one = async (name: string) => {
    const [color, normal, rough] = await Promise.all([
      images.loadAsync(`/game/look/${name}-color.webp`), maps.loadAsync(`/game/look/${name}-normal.webp`), maps.loadAsync(`/game/look/${name}-rough.webp`),
    ]);
    for (const t of [normal, rough]) {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 4;
    }
    return { color, normal, rough };
  };
  try {
    const [wall, floor, steel, wood] = await Promise.all(["wall", "floor", "steel", "wood"].map(one));
    return { wall, floor, steel, wood };
  } catch (e) {
    console.warn("[game] painted surfaces only:", e);
    return null;
  }
}

/** Works a photograph's light and dark into a painted surface. */
export function photo(t: THREE.CanvasTexture, image: HTMLImageElement | undefined, strength: number) {
  if (!image) return t;
  const c = t.image as HTMLCanvasElement;
  const g = c.getContext("2d")!;
  g.save();
  g.globalCompositeOperation = "overlay";
  g.globalAlpha = strength;
  g.drawImage(image, 0, 0, c.width, c.height);
  g.restore();
  t.needsUpdate = true;
  return t;
}

/** Woven cloth, for the uniforms. */
export function weave() {
  const [c, g] = canvas(64, 64);
  for (let y = 0; y < 64; y += 4)
    for (let x = 0; x < 64; x += 4) {
      g.fillStyle = ((x + y) / 4) % 2 ? "#9a9a9a" : "#707070";
      g.fillRect(x, y, 4, 4);
    }
  const t = toTexture(c, false);
  t.repeat.set(9, 9);
  return t;
}

/** Less light reaches the corners under the ceiling and above the floor, and dirt gathers there. */
function corners(g: CanvasRenderingContext2D, w: number, h: number) {
  for (const [from, to, dark] of [[0, h * 0.2, 0.62], [h, h * 0.8, 0.5]]) {
    const s = g.createLinearGradient(0, from, 0, to);
    s.addColorStop(0, `rgba(0,0,0,${dark})`);
    s.addColorStop(0.35, `rgba(0,0,0,${dark * 0.4})`);
    s.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = s;
    g.fillRect(0, 0, w, h);
  }
}

/** A concrete column: the lines its mould left, a painted band, and what people and trolleys did to it. */
export function pillar(stripe = "#c08a2a") {
  const [c, g] = canvas(1024, 768);
  g.fillStyle = "#6d7378";
  g.fillRect(0, 0, 1024, 768);
  for (let i = 0; i < 60; i++) {
    const [x, y, r] = [Math.random() * 1024, Math.random() * 768, 40 + Math.random() * 120];
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, `rgba(${Math.random() > 0.5 ? "28,32,36" : "168,172,174"},0.13)`);
    s.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = s;
    g.fillRect(0, 0, 1024, 768);
  }
  for (const y of [190, 380]) (g.fillStyle = "rgba(0,0,0,.4)"), g.fillRect(0, y, 1024, 3), (g.fillStyle = "rgba(255,255,255,.12)"), g.fillRect(0, y + 3, 1024, 2);
  for (const x of [250, 762]) (g.fillStyle = "rgba(0,0,0,.3)"), g.fillRect(x, 0, 3, 768);
  g.fillStyle = stripe;
  g.fillRect(0, 462, 1024, 9);
  for (let i = 0; i < 26; i++) { // black and yellow at the foot, half worn away
    g.fillStyle = i % 2 ? "#17191b" : "#a88420";
    g.beginPath();
    for (const [x, y] of [[0, 700], [40, 700], [10, 768], [-30, 768]]) g.lineTo(i * 39.4 + x, y);
    g.fill();
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = `rgba(${Math.random() > 0.4 ? "96,101,105" : "25,27,29"},${Math.random() * 0.55})`;
    g.fillRect(Math.random() * 1024, 470 + Math.random() ** 0.5 * 298, 2 + Math.random() * 26, 1 + Math.random() * 3);
  }
  for (let i = 0; i < 30; i++) { // water ran down here once
    const s = g.createLinearGradient(0, 0, 0, 200 + Math.random() * 300);
    s.addColorStop(0, "rgba(20,24,26,.28)");
    s.addColorStop(1, "rgba(20,24,26,0)");
    g.fillStyle = s;
    g.fillRect(Math.random() * 1024, 0, 3 + Math.random() * 12, 520);
  }
  corners(g, 1024, 768);
  grain(g, 1024, 768, 9000, 0.05);
  return toTexture(c);
}

/** The silo's lining: riveted steel sheets, two by two, streaked by years of rain. */
export function sheets() {
  const [c, g] = canvas(512, 512);
  for (const [x, y, tone] of [[0, 0, 98], [256, 0, 91], [0, 256, 90], [256, 256, 101]]) {
    g.fillStyle = `rgb(${tone - 6},${tone + 2},${tone + 9})`;
    g.fillRect(x, y, 256, 256);
    const s = g.createLinearGradient(0, y, 0, y + 256);
    s.addColorStop(0, "rgba(0,0,0,.32)");
    s.addColorStop(0.18, "rgba(0,0,0,.05)");
    s.addColorStop(1, "rgba(255,255,255,.05)");
    g.fillStyle = s;
    g.fillRect(x, y, 256, 256);
    g.strokeStyle = "rgba(8,10,13,.8)";
    g.lineWidth = 4;
    g.strokeRect(x, y, 256, 256);
    for (let i = 0; i < 6; i++)
      for (const [px, py] of [[22 + i * 42.5, 14], [22 + i * 42.5, 242]]) {
        g.fillStyle = "rgba(0,0,0,.5)";
        g.fillRect(x + px - 3, y + py - 2, 7, 7);
        g.fillStyle = "rgba(205,214,222,.5)";
        g.fillRect(x + px - 3, y + py - 3, 5, 5);
      }
  }
  for (let i = 0; i < 46; i++) {
    const y = Math.random() * 512;
    const s = g.createLinearGradient(0, y, 0, y + 200);
    s.addColorStop(0, `rgba(${Math.random() > 0.35 ? "18,20,22" : "92,58,32"},.3)`);
    s.addColorStop(1, "rgba(18,20,22,0)");
    g.fillStyle = s;
    g.fillRect(Math.random() * 512, y, 2 + Math.random() * 9, 200);
  }
  grain(g, 512, 512, 6000, 0.05);
  return toTexture(c);
}

export function wall(base = "#5d6873", panel = "#38424d", stripe = "#c08a2a") {
  const [c, g] = canvas(512, 768);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 768);
  for (let i = 0; i < 26; i++) {
    const [x, y, r] = [Math.random() * 512, Math.random() * 768, 60 + Math.random() * 130];
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    s.addColorStop(0, `rgba(${Math.random() > 0.5 ? "20,26,34" : "150,160,170"},0.12)`);
    s.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = s;
    g.fillRect(0, 0, 512, 768);
  }
  g.fillStyle = panel; // the lower panel
  g.fillRect(0, 470, 512, 298);
  g.fillStyle = stripe;
  g.fillRect(0, 462, 512, 9);
  grain(g, 512, 768, 9000, 0.05);
  corners(g, 512, 768);
  g.strokeStyle = "rgba(0,0,0,0.45)";
  g.lineWidth = 3;
  g.strokeRect(1, 1, 510, 766);
  g.beginPath();
  g.moveTo(256, 471);
  g.lineTo(256, 740);
  g.stroke();
  g.fillStyle = "#171c22";
  g.fillRect(0, 736, 512, 32);
  g.fillStyle = "rgba(210,220,230,0.35)";
  for (const [x, y] of [[18, 490], [238, 490], [274, 490], [494, 490], [18, 718], [238, 718], [274, 718], [494, 718]]) {
    g.beginPath();
    g.arc(x, y, 4, 0, 7);
    g.fill();
  }
  return toTexture(c);
}

export function floor() {
  const [c, g] = canvas(512, 512);
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 2; x++) {
      g.fillStyle = (x + y) % 2 ? "#39424c" : "#414b56";
      g.fillRect(x * 256, y * 256, 256, 256);
      g.strokeStyle = "#1b2127";
      g.lineWidth = 5;
      g.strokeRect(x * 256, y * 256, 256, 256);
    }
  grain(g, 512, 512, 9000, 0.06);
  return toTexture(c);
}

export function ceiling() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#1d2329";
  g.fillRect(0, 0, 256, 256);
  grain(g, 256, 256, 1500, 0.05);
  g.strokeStyle = "#11151a";
  g.lineWidth = 6;
  g.strokeRect(0, 0, 256, 256);
  return toTexture(c);
}

export function crate() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#6a5637";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5; i++) {
    g.fillStyle = i % 2 ? "#5f4c30" : "#735e3d";
    g.fillRect(0, i * 51, 256, 49);
  }
  g.strokeStyle = "#3d301d";
  g.lineWidth = 22;
  g.strokeRect(11, 11, 234, 234);
  g.lineWidth = 16;
  g.beginPath();
  g.moveTo(20, 236);
  g.lineTo(236, 20);
  g.stroke();
  grain(g, 256, 256, 3000, 0.07);
  g.fillStyle = "rgba(20,15,8,0.75)";
  g.font = "700 34px monospace";
  g.fillText("PIA", 34, 66);
  return toTexture(c);
}

export function metal() {
  const [c, g] = canvas(256, 256);
  g.fillStyle = "#6f7b87";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) {
    g.fillStyle = `rgba(${Math.random() > 0.5 ? 255 : 0},${Math.random() > 0.5 ? 255 : 0},255,0.03)`;
    g.fillRect(0, i, 256, 2);
  }
  g.fillStyle = "#e0a63a";
  for (let i = -1; i < 9; i++) {
    g.beginPath();
    g.moveTo(i * 32, 256);
    g.lineTo(i * 32 + 16, 256);
    g.lineTo(i * 32 + 40, 226);
    g.lineTo(i * 32 + 24, 226);
    g.fill();
  }
  grain(g, 256, 256, 2500, 0.05);
  return toTexture(c);
}

/** A sign or a monitor: a few lines of text on a dark panel. */
export function sign(lines: { text: string; color: string; size: number }[], w = 512, h = 256, back = "#07110d") {
  const [c, g] = canvas(w, h);
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = lines[0]?.color ?? "#fff";
  g.globalAlpha = 0.5;
  g.lineWidth = 6;
  g.strokeRect(10, 10, w - 20, h - 20);
  g.globalAlpha = 1;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const total = lines.reduce((n, l) => n + l.size * 1.35, 0);
  let y = h / 2 - total / 2;
  for (const l of lines) {
    g.fillStyle = l.color;
    g.font = `700 ${l.size}px ui-monospace, Consolas, monospace`;
    g.fillText(l.text, w / 2, y + l.size * 0.67, w - 50);
    y += l.size * 1.35;
  }
  return toTexture(c);
}

export function glow() {
  const [c, g] = canvas(128, 128);
  const s = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  // Fades out slowly towards the edge: night vision shows even the faintest rim.
  for (let i = 0; i <= 16; i++) s.addColorStop(i / 16, `rgba(255,255,255,${(0.9 * (1 - i / 16) ** 3.2).toFixed(4)})`);
  g.fillStyle = s;
  g.fillRect(0, 0, 128, 128);
  return toTexture(c);
}

/** A puff of smoke: many soft blobs, brighter on top. */
export function smoke() {
  const [c, g] = canvas(256, 256);
  for (let i = 0; i < 90; i++) {
    const [a, d] = [Math.random() * 7, Math.random() ** 0.7 * 74];
    const [x, y, r] = [128 + Math.cos(a) * d, 128 + Math.sin(a) * d, 18 + Math.random() * 34];
    const s = g.createRadialGradient(x, y, 0, x, y, r);
    const light = Math.round(200 - (y - 128) * 0.55 + Math.random() * 25);
    s.addColorStop(0, `rgba(${light},${light},${light},0.22)`);
    s.addColorStop(1, `rgba(${light},${light},${light},0)`);
    g.fillStyle = s;
    g.fillRect(0, 0, 256, 256);
  }
  return toTexture(c);
}

/** A photograph just as it is. */
export function picture(image: HTMLImageElement) {
  const [c, g] = canvas(image.naturalWidth, image.naturalHeight);
  g.drawImage(image, 0, 0);
  return toTexture(c);
}
