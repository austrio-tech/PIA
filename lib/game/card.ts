// Flat things the game draws: the agent card, and the boards on the big screens. Drawn here, shown in 3D and on the page.

import type { Facts } from "./python.ts";

export type Card = { name: string; age: string; height: string; ready: string };
export const CARD = { width: 1024, height: 646 }; // a bank card's shape

export const cardFrom = (f: Facts): Card => ({
  name: (f.agent_name ?? "").trim() || "Agent", age: f.agent_age ?? "", height: f.agent_height ?? "", ready: f.is_ready_for_mission ?? "",
});

const CODE = "ui-monospace, Consolas, monospace";
const TEXT = "Inter, 'Segoe UI', system-ui, sans-serif";

function shape(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
}

function crest(g: CanvasRenderingContext2D, x: number, y: number, s: number, color: string) {
  g.save();
  g.translate(x, y);
  g.scale(s, s);
  g.beginPath();
  g.moveTo(0, -50);
  g.quadraticCurveTo(28, -34, 44, -36);
  g.quadraticCurveTo(46, 22, 0, 52);
  g.quadraticCurveTo(-46, 22, -44, -36);
  g.quadraticCurveTo(-28, -34, 0, -50);
  g.strokeStyle = color;
  g.lineWidth = 6;
  g.stroke();
  g.fillStyle = color;
  g.font = `800 32px ${TEXT}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText("PIA", 0, 0);
  g.restore();
}

/** The front of the card. Like the card in the mission's own files it is in English, in both languages. */
export function drawCard(card: Card, agentId: string, stamp = false): HTMLCanvasElement {
  const c = document.createElement("canvas");
  [c.width, c.height] = [CARD.width, CARD.height];
  const g = c.getContext("2d")!;
  const paper = g.createLinearGradient(0, 0, 1024, 646);
  paper.addColorStop(0, "#f3f1e8");
  paper.addColorStop(1, "#d8dcda");
  shape(g, 0, 0, 1024, 646, 40, paper);
  g.save();
  g.beginPath();
  g.roundRect(0, 0, 1024, 646, 40);
  g.clip();
  g.strokeStyle = "rgba(20,60,80,0.09)"; // the wavy lines banks and passports print
  g.lineWidth = 2;
  for (let i = 0; i < 26; i++) {
    g.beginPath();
    for (let x = 0; x <= 1024; x += 16) g.lineTo(x, 150 + i * 21 + Math.sin(x / 70 + i * 0.5) * 16);
    g.stroke();
  }
  g.fillStyle = "#10273a";
  g.fillRect(0, 0, 1024, 124);
  g.fillStyle = "#f2b33d";
  g.fillRect(0, 124, 1024, 9);
  g.restore();
  crest(g, 76, 62, 0.92, "#f2b33d");
  g.textBaseline = "alphabetic";
  g.fillStyle = "#ffffff";
  g.font = `700 36px ${TEXT}`;
  g.fillText("PYTHON INTELLIGENCE AGENCY", 148, 58);
  g.fillStyle = "#a9c1d0";
  g.font = `600 27px ${TEXT}`;
  g.fillText("AGENT CARD", 148, 98);
  shape(g, 812, 40, 172, 46, 23, "#f2b33d");
  g.fillStyle = "#10273a";
  g.font = `800 25px ${TEXT}`;
  g.textAlign = "center";
  g.fillText("TRAINING", 898, 72);
  g.textAlign = "left";

  shape(g, 46, 176, 236, 292, 14, "#24485c"); // no photo: a secret agent's silhouette
  g.save();
  g.beginPath();
  g.roundRect(46, 176, 236, 292, 14);
  g.clip();
  g.fillStyle = "#0b1a25";
  g.beginPath();
  g.ellipse(164, 296, 52, 64, 0, 0, 7);
  g.fill();
  g.beginPath();
  g.ellipse(164, 482, 116, 104, 0, 0, 7);
  g.fill();
  g.beginPath(); // hat
  g.ellipse(164, 262, 88, 15, 0, 0, 7);
  g.fill();
  g.fillRect(114, 212, 100, 50);
  g.restore();

  const fit = (text: string, size: number, max: number, font: string) => {
    do g.font = `${font.replace("$", String(size))}`;
    while (g.measureText(text).width > max && (size -= 2) > 20);
  };
  g.fillStyle = "#5a6c76";
  g.font = `600 22px ${TEXT}`;
  g.fillText("NAME", 326, 200);
  g.fillStyle = "#0f2230";
  fit(card.name, 58, 650, `800 $px ${TEXT}`);
  g.fillText(card.name, 326, 258, 650);
  ([["AGE", card.age], ["HEIGHT", card.height && `${card.height} m`], ["READY", card.ready]] as const).forEach(([label, value], i) => {
    const x = 326 + i * 222;
    g.fillStyle = "#5a6c76";
    g.font = `600 22px ${TEXT}`;
    g.fillText(label, x, 318);
    g.fillStyle = "#0f2230";
    fit(value, 40, 205, `700 $px ${CODE}`);
    g.fillText(value, x, 366, 205);
  });
  g.fillStyle = "#5a6c76";
  g.font = `600 22px ${TEXT}`;
  g.fillText("AGENT NO.", 326, 422);
  g.fillStyle = "#0f2230";
  g.font = `700 40px ${CODE}`;
  g.fillText(agentId, 326, 468, 640);
  let x = 46; // a bar code made of the agent number
  g.fillStyle = "#0f2230";
  for (let i = 0; x < 960; i++) {
    const n = agentId.charCodeAt(i % agentId.length) * (i + 3);
    g.fillRect(x, 514, 2 + (n % 4) * 2, 92);
    x += 8 + (n % 3) * 3 + (n % 4) * 2;
  }
  if (stamp) {
    g.translate(740, 420);
    g.rotate(-0.2);
    g.strokeStyle = g.fillStyle = "rgba(190,32,38,0.9)";
    g.lineWidth = 9;
    g.beginPath();
    g.roundRect(-245, -76, 490, 152, 16);
    g.stroke();
    g.textAlign = "center";
    g.font = `900 62px ${TEXT}`;
    g.fillText("TRAINING", 0, -8);
    g.fillText("COMPLETE", 0, 54);
  }
  return c;
}

/** The back: what the guard doesn't see. */
export function drawCardBack(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  [c.width, c.height] = [512, 323];
  const g = c.getContext("2d")!;
  shape(g, 0, 0, 512, 323, 20, "#10273a");
  g.fillStyle = "#05090d";
  g.fillRect(0, 34, 512, 58);
  crest(g, 256, 200, 1.4, "#f2b33d");
  return c;
}

export type Row = { name: string; state: "wait" | "ok" | "now"; note: string };

/** The board on the big screen: one row per lock or station, and one big line at the bottom. English, like every sign in the building. */
export function drawBoard(g: CanvasRenderingContext2D, title: string, ok: string, rows: Row[], big: { label: string; text: string; color?: string }) {
  const { width: w, height: h } = g.canvas;
  const back = g.createLinearGradient(0, 0, 0, h);
  back.addColorStop(0, "#0a1722");
  back.addColorStop(1, "#050b11");
  g.fillStyle = back;
  g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(98,200,245,0.05)";
  for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 2, h);
  for (let y = 0; y < h; y += 64) g.fillRect(0, y, w, 2);
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillStyle = "#62c8f5";
  g.font = `800 58px ${TEXT}`;
  g.fillText(title, 60, 74);
  const done = rows.filter((r) => r.state === "ok").length;
  g.textAlign = "right";
  g.fillStyle = done === rows.length ? "#3ddc8f" : "#f2b33d";
  g.fillText(`${done} / ${rows.length}`, w - 60, 74);
  const step = 92;
  rows.forEach((r, i) => {
    const y = 134 + i * step;
    const color = r.state === "ok" ? "#3ddc8f" : r.state === "now" ? "#f2b33d" : "#6b7c8a";
    shape(g, 56, y, w - 112, step - 14, 12, r.state === "wait" ? "rgba(255,255,255,0.03)" : r.state === "ok" ? "rgba(61,220,143,0.1)" : "rgba(242,179,61,0.12)");
    g.fillStyle = color;
    g.beginPath();
    g.arc(100, y + 39, 15, 0, 7);
    g.fill();
    g.textAlign = "left";
    g.fillStyle = r.state === "wait" ? "#8fa0ad" : "#eef4f8";
    g.font = `700 38px ${TEXT}`;
    g.fillText(r.name, 142, y + 41, 560);
    g.fillStyle = "#b9c8d3";
    g.font = `500 33px ${CODE}`;
    g.fillText(r.note, 730, y + 41, w - 1050);
    g.textAlign = "right";
    g.fillStyle = color;
    g.font = `800 38px ${TEXT}`;
    g.fillText(r.state === "ok" ? ok : r.state === "now" ? "..." : "--", w - 92, y + 41);
  });
  const y = 134 + rows.length * step + 14;
  g.textAlign = "center";
  g.fillStyle = "#8fa0ad";
  g.font = `600 32px ${TEXT}`;
  g.fillText(big.label, w / 2, y + 24);
  g.fillStyle = big.color ?? "#eef4f8";
  g.font = `800 ${Math.min(150, h - y - 66)}px ${CODE}`;
  g.fillText(big.text, w / 2, y + 56 + (h - y - 66) / 2, w - 120);
}
