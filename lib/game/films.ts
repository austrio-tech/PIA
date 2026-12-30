// The scenes the game plays by itself: the card printer, "show me your card", the break-in as security cameras saw it, and
// the flight. Each one moves the engine's own building, people and camera. What it says and shows on the page is up to
// PlayMission.tsx, which listens for the cues.

import * as THREE from "three";
import { drawCard } from "./card.ts";
import { type Game, EYE, turn } from "./engine.ts";
import type { Pose } from "./people.ts";
import { CELL, DIFFICULTY, type Dir, type Spot } from "./levels.ts";
import { CLIMB, flightAt, IGNITION, ORBIT } from "./rocket.ts";
import { KNOCK } from "./satellite.ts";
import { GROUND } from "./sky.ts";
import { drawLink } from "./wrist.ts";
import { cellOf, mid, standAt, STEP } from "./world.ts";

const ease = (k: number) => ((k = Math.max(0, Math.min(1, k))), k * k * (3 - 2 * k));
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** The way to face to look from one place to another. */
const facing = (from: { x: number; z: number }, to: { x: number; z: number }) => Math.atan2(from.x - to.x, from.z - to.z);

/** Says each cue once. */
function cues(g: Game) {
  const said = new Set<string>();
  return (name: string, n?: number) => {
    const key = `${name}${n ?? ""}`;
    if (said.has(key)) return;
    said.add(key);
    g.emit({ type: "cue", name, n });
  };
}

function aim(g: Game, at: THREE.Vector3, to: THREE.Vector3, fov = 72) {
  g.camera.position.copy(at);
  g.camera.up.set(0, 1, 0);
  g.camera.lookAt(to);
  if (g.camera.fov !== fov) {
    g.camera.fov = fov;
    g.camera.updateProjectionMatrix();
  }
}

/** The card in front of the agent's eyes. flip: 0 shows the agent the front, 1 shows it to whoever stands opposite. */
function hold(g: Game, raise: number, flip = 0, x = 0, y = 0, far = 0.31) {
  const card = g.card!;
  g.camera.updateMatrixWorld();
  card.visible = true;
  card.position.copy(g.camera.localToWorld(V(x, y - (1 - ease(raise)) * 0.36, -far)));
  card.quaternion.copy(g.camera.quaternion).multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05, ease(flip) * Math.PI + Math.sin(g.clock * 1.3) * 0.03, Math.sin(g.clock * 0.9) * 0.012)));
}

/** The first seconds of a mission: the building with its lights on. Then PIA pulls the plug, and the goggles go on. */
export function lightsOut(g: Game) {
  const yaw = g.yaw;
  g.lights(true, true);
  g.bare = true;
  let done = 0;
  return g.film((t) => {
    const up = ease((t - 0.3) / 1.2);
    g.eye = 1 + (EYE - 1) * up;
    g.yaw = yaw + 0.436 * (1 - up);
    g.pitch = 0.05 * Math.sin(up * Math.PI);
    g.place();
    if (t > 1.6 && done < 1) (done = 1), g.sound.blackout(), g.lights(false);
    if (t > 2.8 && done < 2) (done = 2), g.sound.use(), (g.bare = false);
    return t > 3.4;
  }, () => {
    g.lights(false, true);
    g.bare = false;
    [g.eye, g.yaw, g.pitch] = [EYE, yaw, 0];
    g.place();
  });
}

/** Where a door stands on the map, and the way to the room before it. */
function doorOf(g: Game, n: number) {
  const z = g.level.map.findIndex((r) => r.includes(String(n)));
  const x = g.level.map[z].indexOf(String(n));
  const [dx, dz] = Object.values(STEP).find(([a, b]) => g.world.room(x + a, z + b) === n - 1)!;
  return { x, z, dx, dz };
}

/** How high each part of the rocket sits, in the rocket's own measures. */
const PART = { fuel: 4, stages: 6, cabin: 9.7, nose: 11.4, antenna: 11.8, clock: 7.4, fins: 1.5 };

/** Out of the terminal: look what your code did. First the rocket's part behind the glass or the cables on the wall, if this lock has one of those in sight, and then its door. */
export function reveal(g: Game, lock: number) {
  const { terminals, rocket, map, wires, guards } = g.level;
  const t0 = terminals[lock - 1];
  const door = doorOf(g, lock);
  const gate = { x: mid(door.x), y: 1.45, z: mid(door.z) };
  const [fx, fz] = STEP[t0.face];
  const glass = rocket && map[t0.z - fz]?.[t0.x - fx] === "o";
  let first: { x: number; y: number; z: number } | null = null;
  const lean = V(); // over to the glass, past the monitor: from further back the ceiling hides the rocket's top
  if (glass) {
    const { x, y, z } = g.rocket!.root.position;
    first = { x, y: y + PART[rocket[lock]], z };
    const side = Math.sign((x - mid(t0.x)) * fz - (z - mid(t0.z)) * fx) || 1; // the side the rocket is on
    lean.set(mid(t0.x) - fx * 0.55 + fz * side * 0.8 - g.x, 0.12, mid(t0.z) - fz * 0.55 - fx * side * 0.8 - g.z);
  } else if (wires?.lock === lock) first = { x: mid(wires.x), y: 1.75, z: mid(wires.z) };
  const away = guards.some((x) => x.leavesAfter === lock);
  // Standing close to the door's own wall, one sees only its edge: then the agent takes a step back from that wall.
  const [off, along] = [(g.x - gate.x) * door.dx + (g.z - gate.z) * door.dz, Math.abs((g.x - gate.x) * door.dz) + Math.abs((g.z - gate.z) * door.dx)];
  const back = off < along * 0.6 ? 1.6 : 0;
  let gone = 0;
  const second = first ? 2.4 : 0;
  const [yaw, pitch, eye] = [g.yaw, g.pitch, g.eye];
  const at = V();
  const point = (to: { x: number; y: number; z: number }) => {
    const flat = Math.hypot(to.x - at.x, to.z - at.z);
    return { yaw: facing(at, to), pitch: Math.atan2(to.y - at.y, flat) };
  };
  let done = 0;
  const end = () => {
    const p = (at.set(g.x, EYE, g.z), point(gate));
    [g.yaw, g.pitch, g.eye] = [p.yaw, 0, EYE];
    g.place();
  };
  return g.film((t) => {
    const step = back * ease((t - second) / 0.9) - gone;
    gone += step;
    if (step > 0) [g.x, g.z] = g.world.move(g.x, g.z, door.dx * step, door.dz * step, 0.32);
    const near = first ? ease(t / 0.8) * (1 - ease((t - second) / 0.7)) : 0;
    g.eye = eye + (EYE - eye) * ease(t / 0.5);
    at.set(g.x, g.eye, g.z).addScaledVector(lean, near);
    const go = ease(t / 0.6);
    let to = first ? point(first) : point(gate);
    if (first && t > second) {
      const b = point(gate);
      const k = ease((t - second) / 0.7);
      to = { yaw: to.yaw + turn(b.yaw - to.yaw) * k, pitch: to.pitch * (1 - k) + b.pitch * k };
    }
    g.yaw = yaw + turn(to.yaw - yaw) * go;
    g.pitch = pitch + (to.pitch - pitch) * go;
    g.place();
    g.camera.position.addScaledVector(lean, near);
    if (first && t > 0.4 && done < 1) (done = 1), g.release("part");
    if (glass && t > 2.2 && done < 2) (done = 2), g.sound.settle(); // the part is down
    if (t > second + (first ? 0.2 : 0.5) && done < 3) {
      done = 3;
      g.release();
      if (away) g.sound.leaves();
    }
    return t > (first ? 3.5 : 2.2);
  }, end);
}
/** After a door with this lock, HQ waits this long: somebody can still be heard on his way to lunch. */
export const quiet = (g: Game, lock: number) => (g.level.guards.some((x) => x.leavesAfter === lock) ? 3400 : 0);

/** Lock 1 is open: the printer makes the agent's card, and hands it over. Ends when g.taken is set. */
export function printCard(g: Game) {
  const cue = cues(g);
  const { slot, out, lamp } = g.printer!;
  const card = g.card!;
  const [from, look] = [g.camera.position.clone(), g.camera.quaternion.clone()];
  const at = slot.clone().addScaledVector(out, 0.82).add(V(0, 0.4, 0));
  const flat = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), Math.atan2(out.x, out.z));
  aim(g, at, slot.clone().add(V(0, 0.06, 0)));
  const there = g.camera.quaternion.clone();
  g.taken = false;
  let gone = 0;
  let line = -1;
  return g.film((t, dt) => {
    const k = ease(t / 0.9);
    g.camera.position.lerpVectors(from, at, k);
    g.camera.quaternion.slerpQuaternions(look, there, k);
    if (t > 0.7) cue("print");
    const lines = Math.max(0, Math.min(16, Math.floor((t - 0.9) / 0.15)));
    if (lines !== line && t > 0.9) {
      line = lines;
      if (lines < 16) g.sound.print();
      g.bare = true; // goggles up: a card is worth seeing in colour
    }
    card.visible = t > 0.9;
    lamp.color.set(t > 3.3 ? 0x3ddc8f : Math.sin(t * 20) > 0 ? 0xf2b33d : 0x3a2a0a);
    const rest = slot.clone().add(V(0, -0.1 + (0.19 * lines) / 16, 0));
    card.position.copy(rest);
    card.quaternion.copy(flat);
    if (t > 3.5) {
      const m = ease((t - 3.5) / 0.8);
      const [p, q] = [card.position.clone(), card.quaternion.clone()];
      hold(g, 1);
      card.position.lerpVectors(p, card.position, m);
      card.quaternion.slerpQuaternions(q, card.quaternion, m);
      cue("hold");
    }
    if (!g.taken) return false;
    gone += dt;
    hold(g, 1 - gone / 0.3);
    return gone > 0.3;
  }, () => g.own());
}

/** What the arm screen is linked to: a door, or a camera. */
export type Link = { cam?: number; name: string; done: string; at: { x: number; y?: number; z: number } };
export function linkTo(g: Game, what: { door: number } | { cam: number }): Link {
  if ("cam" in what) return { cam: what.cam, name: `CAMERA ${what.cam + 1}`, done: "LOOPED", at: g.cams[what.cam].eye };
  const t = g.level.terminals[what.door - 1];
  return { name: `DOOR ${what.door}`, done: "OPEN", at: { x: mid(t.x), z: mid(t.z) } };
}

/** The left arm comes up, and its screen links to a door or a camera. It stays up when the film is over. */
export function raiseArm(g: Game, link: Link) {
  const { wrist } = g;
  const { at } = link;
  const up = at.y === undefined ? -0.04 : Math.atan2(at.y - g.eye, Math.hypot(at.x - g.x, at.z - g.z)) * 0.6;
  wrist.root.visible = true;
  g.sound.use();
  let said = false;
  let drawn = -1;
  return g.film((t, dt) => {
    g.yaw += turn(facing(g, at) - g.yaw) * Math.min(1, dt * 7);
    g.pitch += (up - g.pitch) * Math.min(1, dt * 7);
    g.place();
    // Up, then the other hand taps the glass, and the link starts.
    const tap = t < 0.7 || t > 1.75 ? 0 : t < 1 ? ((t - 0.7) / 0.3) * 0.6 : t < 1.15 ? 0.6 + ((t - 1) / 0.15) * 0.4 : Math.max(0, 1 - (t - 1.15) / 0.6);
    wrist.pose(Math.min(1, t / 0.85), g.clock, tap);
    if (t - drawn > 0.06) {
      drawn = t;
      wrist.draw((ctx, w, h) => drawLink(ctx, w, h, link.name, "link", Math.max(0, Math.min(1, (t - 1.15) / 0.8))));
    }
    if (t > 1.15 && !said) {
      said = true;
      g.sound.beep();
    }
    return t > 2.05;
  });
}

/** And down again: with the good news first, if the door is open or the tape is running now. */
export function lowerArm(g: Game, link: Link, open: boolean) {
  const { wrist } = g;
  const cam = open && link.cam !== undefined ? g.cams[link.cam] : null;
  const wait = cam ? 0.7 : open ? 1.1 : 0;
  let drawn = -1;
  let nodded = false;
  const [yaw, pitch] = [g.yaw, g.pitch];
  if (cam) {
    cam.fan.visible = false;
    (cam.light.material as THREE.MeshBasicMaterial).color.set(0x3ddc8f);
  }
  return g.film((t) => {
    if (open && t < 0.7 && t - drawn > 0.06 && (drawn = t) >= 0) wrist.draw((ctx, w, h) => drawLink(ctx, w, h, link.name, "open", Math.min(1, t / 0.5), link.done));
    wrist.pose(1 - Math.max(0, Math.min(1, (t - wait) / 0.5)), g.clock);
    if (cam) {
      // It is on our side now, and says so: a closer look at it, one nod.
      const near = ease((t - 0.75) / 0.55) * (1 - ease((t - 2.1) / 0.45));
      const [ex, ez] = [cam.eye.x - g.x, cam.eye.z - g.z];
      g.camera.rotation.set(pitch + (Math.atan2(cam.eye.y - g.eye, Math.hypot(ex, ez)) - pitch) * near, yaw + turn(facing(g, cam.eye) - yaw) * near, 0);
      g.camera.fov = 72 - (72 - Math.max(9, (2 * Math.atan(0.7 / Math.hypot(ex, ez)) * 180) / Math.PI)) * near;
      g.camera.updateProjectionMatrix();
      cam.mount.rotation.x = -0.35 - 0.32 * Math.sin(Math.PI * ease((t - 1.35) / 0.65));
      if (t > 1.35 && !nodded) (nodded = true), g.sound.beep();
      return t > 2.6;
    }
    return t > wait + 0.5;
  }, () => {
    if (cam) g.own();
    wrist.root.visible = false;
  });
}

/** From behind: a sleep patch on his neck. His knees give way, his torch goes out, and he sleeps until the morning. */
export function putToSleep(g: Game, who: number) {
  const guard = g.guards[who];
  const { wrist } = g;
  const from = guard.yaw;
  const by = turn(g.bed(guard) - from);
  const neck = 1.5;
  let heard = 0;
  guard.alarm = 0;
  let k = 0;
  return g.film((t, dt) => {
    const [dx, dz] = [g.x - guard.x, g.z - guard.z];
    const d = Math.hypot(dx, dz) || 1;
    // A step closer, then a step back to give him room.
    const want = t < 0.62 ? 0.62 : 1.25;
    const step = Math.max(-1.6 * dt, Math.min(2.4 * dt, want - d));
    [g.x, g.z] = g.world.move(g.x, g.z, (dx / d) * step, (dz / d) * step, 0.3);
    g.eye += (EYE - g.eye) * Math.min(1, dt * 7);
    if (t > 0.55) {
      if (guard.mode !== "asleep") {
        guard.mode = "asleep";
        guard.fan.visible = false;
        g.sound.patch();
      }
      k = Math.min(1, (t - 0.65) / 1.9);
      if (heard < 1 && k > 0.42) (heard = 1), g.sound.fall();
      if (heard < 2 && k > 0.84) (heard = 2), g.sound.fall();
      guard.who.down.k = Math.max(0.001, k);
      guard.yaw = from + by * ease(k / 0.7);
      guard.amount *= Math.max(0, 1 - dt * 9);
      guard.who.head.rotation.y = 0;
      guard.who.walk(guard.phase, guard.amount, "walk", g.clock);
      guard.who.root.rotation.y = guard.yaw;
    }
    if (heard < 3 && t > 2.65) (heard = 3), g.sound.breath(); // the first breath is what says: asleep
    // Eyes on his neck first, then on the way down with him.
    const low = ease((k - 0.05) / 0.85);
    g.yaw += turn(facing(g, guard) - g.yaw) * Math.min(1, dt * 9);
    const down = t < 3.3 ? Math.atan2(neck + (0.25 - neck) * low - g.eye, Math.max(0.6, d)) : 0; // and then up again
    g.pitch += (down - g.pitch) * Math.min(1, dt * (t < 3.3 ? 8 : 5));
    g.place();
    g.camera.position.y -= 0.03 * Math.sin(Math.PI * Math.max(0, Math.min(1, (t - 2.7) / 0.9))); // and the agent breathes out
    wrist.reach(t < 0.75 ? Math.min(1, t / 0.45) : 1 - (t - 0.75) / 0.4);
    return t > 3.95;
  }, () => {
    wrist.reach(0);
    g.pitch = 0;
    g.layDown(guard, from + by);
  });
}

/** The I key: the card up close, until g.taken is set. */
export function readCard(g: Game) {
  g.taken = false;
  g.bare = true;
  let up = 0;
  return g.film((_, dt) => {
    up += (g.taken ? -dt : dt) / 0.3;
    up = Math.min(1, up);
    hold(g, up);
    return g.taken && up <= 0;
  }, () => g.own());
}

/** Training, caught by a guard: they walk up, the agent shows the card, and hears what a real mission would have cost. `clip`: which of the two warnings. */
export function askedByGuard(g: Game, clip: 1 | 2 = 1) {
  const cue = cues(g);
  const guard = g.guards[g.culprit];
  const way = g.world.route({ x: cellOf(guard.x), z: cellOf(guard.z) }, { x: cellOf(g.x), z: cellOf(g.z) }) ?? [];
  let here = 0;
  let shaking = -1; // since when he shakes his head: "Nobody tells me anything"
  guard.alarm = 0;
  return g.film((t, dt) => {
    g.yaw += turn(facing(g, guard) - g.yaw) * Math.min(1, dt * 7);
    g.pitch += ((here && t - here > 2.7 ? 0.005 : -0.02) - g.pitch) * Math.min(1, dt * 7);
    g.eye += (EYE - g.eye) * Math.min(1, dt * 6);
    g.place();
    const d = Math.hypot(guard.x - g.x, guard.z - g.z);
    let step = 0;
    if (!here && d > 1.5 && way.length && t < 6) {
      const next = way.length > 1 || d > 2.4 ? { x: mid(way[0].x), z: mid(way[0].z) } : { x: g.x, z: g.z };
      const far = Math.hypot(next.x - guard.x, next.z - guard.z);
      step = Math.min(far, 3 * dt);
      if (far < 0.1) way.shift();
      else (guard.x += ((next.x - guard.x) / far) * step), (guard.z += ((next.z - guard.z) / far) * step);
    } else {
      here ||= t;
      if (d < 1.3) [guard.x, guard.z] = g.world.move(guard.x, guard.z, ((guard.x - g.x) / (d || 1)) * dt, ((guard.z - g.z) / (d || 1)) * dt, 0.3);
    }
    guard.yaw += turn(facing(guard, g) - guard.yaw) * Math.min(1, dt * 8);
    guard.amount += ((step ? 1 : 0) - guard.amount) * Math.min(1, dt * 8);
    guard.phase += step * 4.4;
    const since = here ? t - here : -1;
    Object.assign(guard.who.mouth, g.sound.mouth());
    guard.who.walk(guard.phase, guard.amount, since < 0 ? "point" : since < 0.9 ? "point" : "talk", g.clock);
    // That sentence starts about a third into the clip, in both languages. After it his head is still: that makes the warning serious.
    const said = g.sound.spoken();
    if (clip === 1 && shaking < 0 && since > 1 && (said === null ? since > 3.4 : said > 0.31 && said < 0.45)) shaking = t;
    const sway = shaking < 0 ? 1 : Math.min(1, (t - shaking) / 1.2);
    guard.who.head.rotation.set(0, 0.18 * Math.sin(sway * 4 * Math.PI) * Math.sin(sway * Math.PI) ** 0.5, clip === 2 && here ? 0.08 * ease(since / 0.8) : 0);
    guard.who.root.position.set(guard.x, 0, guard.z);
    guard.who.root.rotation.y = guard.yaw;
    guard.fan.visible = false;
    if (t > 0.25) cue("speak");
    // The card first, and once he has seen it, a good look at his face.
    if (since > 0.1) hold(g, since < 2.9 ? (since - 0.1) / 0.55 : 1 - (since - 2.9) / 0.5, (since - 1.1) / 0.6, -0.17, -0.1, 0.44);
    if (since > 3.4) g.card!.visible = false;
    if (since > 2.7 && g.camera.fov > 33) {
      g.camera.fov = 72 - 40 * ease((since - 2.7) / 1.6);
      g.camera.updateProjectionMatrix();
    }
    return false;
  }, () => {
    Object.assign(guard.who.mouth, { open: 0, wide: 0, round: 0 });
    guard.who.head.rotation.set(0, 0, 0);
    guard.fan.visible = true;
    g.own();
  });
}

/** Training, caught by a camera: the agent holds the card up, and we see what the camera sees while it scans. */
export function askedByCamera(g: Game) {
  const cue = cues(g);
  const c = g.cams[g.culprit];
  const eye = c.eye.clone();
  const ray = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.007), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.25, 0.2), transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false }));
  ray.visible = false;
  g.scene.add(ray);
  const { root, hand } = g.agent;
  return g.film((t, dt) => {
    if (t < 1.9) {
      g.yaw += turn(facing(g, eye) - g.yaw) * Math.min(1, dt * 7);
      g.pitch += (Math.atan2(eye.y - EYE, Math.hypot(eye.x - g.x, eye.z - g.z)) - g.pitch) * Math.min(1, dt * 7);
      g.eye += (EYE - g.eye) * Math.min(1, dt * 6);
      g.place();
      if (t > 0.8) hold(g, (t - 0.8) / 0.5, (t - 1.2) / 0.5, 0, -0.07, 0.4);
      return false;
    }
    cue("feed");
    c.fan.visible = c.mount.visible = false;
    root.visible = true;
    root.position.set(g.x, 0, g.z);
    root.rotation.y = facing(g, eye);
    g.agent.walk(0, 0, "show", g.clock);
    root.updateMatrixWorld();
    const card = g.card!;
    hand.getWorldPosition(card.position).add(V(0, 0.1, 0));
    card.visible = true;
    const zoom = ease((t - 2.4) / 1.8);
    aim(g, eye, V(g.x, 1.2, g.z).lerp(card.position, zoom * 0.75), 58 - 58 * zoom + Math.max(8, (2 * Math.atan(0.62 / eye.distanceTo(card.position)) * 180) / Math.PI) * zoom);
    card.quaternion.copy(g.camera.quaternion);
    if (t > 2.3) cue("speak");
    ray.visible = t > 3.9 && t < 8.5;
    ray.position.copy(card.position).add(V(0, Math.sin((t - 3.9) * 3.4) * 0.1, 0));
    ray.quaternion.copy(card.quaternion);
    return false;
  }, () => {
    c.fan.visible = c.mount.visible = true;
    ray.removeFromParent();
    ray.geometry.dispose();
    g.own();
  });
}

/** A place for a security camera: high up in the room, with a clear view of what happens at `to`. */
function perch(g: Game, room: number, to: { x: number; z: number }, side: readonly [number, number]) {
  let best = { score: -99, at: V(to.x + 2, 2.8, to.z + 2) };
  g.level.map.forEach((row, z) => [...row].forEach((_, x) => {
    if (g.world.room(x, z) !== room || g.world.at(x, z) !== ".") return;
    const at = V(mid(x), 2.75, mid(z));
    const d = Math.hypot(at.x - to.x, at.z - to.z);
    if (d < 2 || !g.world.sees(at, { x: to.x, y: 1.1, z: to.z })) return;
    const score = -Math.abs(d - 4.6) + (2.2 * ((at.x - to.x) * side[0] + (at.z - to.z) * side[1])) / d;
    if (score > best.score) best = { score, at };
  }));
  return best.at;
}

type Shot = { secs: number; room: number; to: { x: number; z: number }; side: readonly [number, number]; step(k: number, dt: number): void };

/** ACCESS GRANTED, or whatever the seven locks were hiding, as a painting in a gilded frame with a brass plate and a lamp. */
function hidden(rows: string[], name: string) {
  const spots = rows.flatMap((row, y) => [...row].flatMap((c, x) => (c === "#" ? [{ x, y }] : [])));
  const span = (k: "x" | "y") => [Math.min(...spots.map((s) => s[k])), Math.max(...spots.map((s) => s[k]))];
  const [[x0, x1], [y0, y1]] = spots.length ? [span("x"), span("y")] : [[0, 1], [0, 1]];
  const [W, H] = [4.5, 2.05];
  const c = document.createElement("canvas");
  [c.width, c.height] = [1536, 700];
  const x = c.getContext("2d")!;
  const night = x.createRadialGradient(768, 330, 80, 768, 350, 900);
  night.addColorStop(0, "#1f4b52");
  night.addColorStop(0.6, "#10292f");
  night.addColorStop(1, "#071215");
  x.fillStyle = night;
  x.fillRect(0, 0, 1536, 700);
  for (let i = 0; i < 2600; i++) { // brush strokes
    x.strokeStyle = `rgba(${Math.random() > 0.5 ? "150,205,200" : "0,8,10"},${Math.random() * 0.06})`;
    x.lineWidth = 1 + Math.random() * 5;
    const [px, py, a] = [Math.random() * 1536, Math.random() * 700, Math.random() * 0.5 - 0.25];
    x.beginPath();
    x.moveTo(px, py);
    x.quadraticCurveTo(px + 30, py + a * 40, px + 40 + Math.random() * 70, py + a * 90);
    x.stroke();
  }
  // Gold leaf, a little wider than tall, like the letters on a terminal are not.
  const cell = Math.min(1320 / (x1 - x0 + 1), 520 / ((y1 - y0 + 1) * 1.7));
  const [left, top] = [768 - ((x1 - x0 + 1) * cell) / 2, 350 - ((y1 - y0 + 1) * cell * 1.7) / 2];
  for (const [dx, color] of [[5, "rgba(0,0,0,.55)"], [0, ""]] as const)
    for (const s of spots) {
      const [px, py] = [left + (s.x - x0) * cell + dx, top + (s.y - y0) * cell * 1.7 + dx];
      if (color) x.fillStyle = color;
      else {
        const leaf = x.createLinearGradient(px, py, px + cell, py + cell * 1.7);
        const k = ((s.x * 7 + s.y * 13) % 5) * 4;
        leaf.addColorStop(0, `rgb(${246 + k / 3},${206 + k},${112 + k})`);
        leaf.addColorStop(1, `rgb(${188 + k},${128 + k},${38 + k})`);
        x.fillStyle = leaf;
      }
      x.fillRect(px, py, cell + 0.6, cell * 1.7 + 0.6);
    }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const root = new THREE.Group();
  const art = new THREE.Group();
  const add = (parent: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, px = 0, py = 0, pz = 0) => {
    const part = new THREE.Mesh(geo, m);
    part.position.set(px, py, pz);
    parent.add(part);
    return part;
  };
  const oil = new THREE.MeshStandardMaterial({ map, roughness: 0.55, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0 });
  const gilt = new THREE.MeshStandardMaterial({ color: 0xb8842f, metalness: 0.9, roughness: 0.36, emissive: 0x4a2c08, emissiveIntensity: 0.5 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x4a545e, metalness: 0.7, roughness: 0.45 });
  const lamp = new THREE.MeshBasicMaterial({ color: 0x000000 });
  add(root, new THREE.PlaneGeometry(W + 0.75, H + 0.75), new THREE.MeshBasicMaterial({ color: 0x020304 }), 0, 0, 0.01); // the space inside the wall
  for (const s of [-1, 1]) {
    add(root, new THREE.BoxGeometry(W + 0.95, 0.09, 0.12), steel, 0, s * (H / 2 + 0.4), 0.05);
    add(root, new THREE.BoxGeometry(0.09, H + 0.8, 0.12), steel, s * (W / 2 + 0.43), 0, 0.05);
  }
  const panels = [-1, 1].map((s) => {
    const g = new THREE.Group();
    add(g, new THREE.BoxGeometry(W / 2 + 0.38, H + 0.72, 0.05).translate((s * (W / 2 + 0.38)) / 2, 0, 0), steel, 0, 0, 0.06);
    for (const y of [-0.8, 0, 0.8]) add(g, new THREE.BoxGeometry(W / 2 + 0.2, 0.03, 0.02), gilt, (s * (W / 2 + 0.38)) / 2, y, 0.09);
    root.add(g);
    return { g, s };
  });
  add(art, new THREE.PlaneGeometry(W, H), oil, 0, 0, 0.05);
  // The frame: three steps, each a little further back.
  for (const [w, z, d] of [[0.1, 0.1, 0.1], [0.2, 0.06, 0.1], [0.27, 0.03, 0.07]] as const)
    for (const s of [-1, 1]) {
      add(art, new THREE.BoxGeometry(W + w * 2, w, d), gilt, 0, s * (H / 2 + w / 2), z);
      add(art, new THREE.BoxGeometry(w, H + w * 2, d), gilt, s * (W / 2 + w / 2), 0, z);
    }
  const plate = document.createElement("canvas");
  [plate.width, plate.height] = [2048, 258]; // sharp enough to fill the picture: the film ends on it
  const p = plate.getContext("2d")!;
  const shine = p.createLinearGradient(0, 0, 2048, 258);
  for (const [k, c] of [[0, "#9c7430"], [0.3, "#d8b160"], [0.52, "#c0923f"], [0.75, "#e0bc6e"], [1, "#94692a"]] as const) shine.addColorStop(k, c);
  p.fillStyle = shine;
  p.fillRect(0, 0, 2048, 258);
  for (let i = 0; i < 900; i++) { // polished for years, always the same way
    p.fillStyle = `rgba(${Math.random() > 0.5 ? "255,236,190" : "60,38,8"},${Math.random() * 0.07})`;
    p.fillRect(Math.random() * 2048 - 200, Math.random() * 258, 100 + Math.random() * 700, 1 + Math.random() * 1.5);
  }
  for (const [d, c] of [[3, "rgba(255,232,176,.8)"], [0, "rgba(58,36,8,.95)"]] as const) { // engraved: a dark cut with a bright lower edge
    p.strokeStyle = p.fillStyle = c;
    p.lineWidth = 5;
    p.strokeRect(34 + d, 30 + d, 1980, 198);
    p.textAlign = "center";
    p.textBaseline = "middle";
    p.font = "700 124px Georgia, serif";
    p.letterSpacing = "14px";
    p.fillText(name.toUpperCase(), 1024 + d, 136 + d, 1700);
  }
  for (const s of [84, 1964]) {
    const head = p.createRadialGradient(s - 8, 121, 2, s, 129, 26);
    head.addColorStop(0, "#f3d99a");
    head.addColorStop(1, "#6e4c17");
    p.fillStyle = head;
    p.beginPath();
    p.arc(s, 129, 24, 0, 7);
    p.fill();
    p.fillStyle = "rgba(40,24,4,.8)";
    p.fillRect(s - 19, 125, 38, 7);
  }
  const brass = new THREE.CanvasTexture(plate);
  brass.colorSpace = THREE.SRGBColorSpace;
  brass.anisotropy = 8;
  add(art, new THREE.PlaneGeometry(1.35, 0.17), new THREE.MeshStandardMaterial({ map: brass, metalness: 0.5, roughness: 0.4 }), 0, -H / 2 - 0.12, 0.158);
  add(art, new THREE.CylinderGeometry(0.035, 0.035, 1.5, 12).rotateZ(Math.PI / 2), gilt, 0, H / 2 + 0.36, 0.34);
  add(art, new THREE.BoxGeometry(1.4, 0.015, 0.03), lamp, 0, H / 2 + 0.325, 0.34);
  for (const s of [-1, 1]) add(art, new THREE.CylinderGeometry(0.014, 0.014, 0.3, 6).rotateX(Math.PI / 2 - 0.5), gilt, s * 0.4, H / 2 + 0.28, 0.2);
  root.add(art);
  return {
    root,
    /** t: seconds since the panels began to move. */
    step(t: number) {
      const open = ease(t / 1.6);
      for (const { g, s } of panels) {
        // Each slides into the wall beside it: what is past the rim is no longer seen.
        g.scale.x = Math.max(0.001, 1 - open);
        g.position.x = s * (W / 2 + 0.38) * open;
        g.visible = open < 1;
      }
      const k = ease((t - 1) / 2.6);
      art.visible = t > 0.2;
      art.scale.setScalar(0.9 + 0.1 * k); // deep in the wall at first
      art.position.z = 0.012 + 0.2 * k;
      const flick = t > 4 ? (t < 4.25 && (t * 24) % 2 < 1 ? 0.2 : 1) : 0; // the lamp above it comes on
      lamp.color.setRGB(3 * flick, 2.3 * flick, 1.4 * flick);
      oil.color.setScalar(0.12 + 0.88 * k);
      gilt.emissiveIntensity = 0.1 + 0.3 * k + 0.6 * flick;
      oil.emissiveIntensity = 0.42 * flick;
    },
  };
}

/** Mission 01's ending: the whole break-in again, camera by camera, then the vault. Cues: shot 0-6, vault, sign, end. */
export function breakIn(g: Game, picture: string[], card: Parameters<typeof drawCard>[0], agentId: string) {
  const cue = cues(g);
  const { terminals, wires } = g.level;
  const { agent } = g;
  const stand = (n: number) => standAt(terminals[n - 1]);
  const put = (at: Spot, yaw: number, pose: Pose = "walk", amount = 0) => {
    agent.root.position.set(mid(at.x), 0, mid(at.z));
    agent.root.rotation.y = yaw;
    agent.walk(g.clock * 7, amount, pose, g.clock);
  };
  const desk = (n: number, pose: "talk" | "show" | "hack"): Shot => {
    const t = terminals[n - 1];
    const s = stand(n);
    const [dx, dz] = STEP[t.face as Dir];
    return {
      secs: 2.7, room: n - 1, to: { x: mid(s.x) - dx * 0.6, z: mid(s.z) - dz * 0.6 }, side: [dx * 0.5 - dz * 0.85, dz * 0.5 + dx * 0.85],
      step: () => put(s, facing(s, t), pose),
    };
  };
  const grid = doorOf(g, 2);
  const vault = doorOf(g, 7);
  const hall = stand(7);
  const shots: Shot[] = [
    desk(1, "show"),
    {
      secs: 3, room: 1, to: { x: mid(grid.x + grid.dx), z: mid(grid.z + grid.dz) }, side: [grid.dx, grid.dz],
      step(k) {
        g.doors.get(2)!.move(ease((k - 0.25) / 0.6));
        put({ x: grid.x + grid.dx * 1.7, z: grid.z + grid.dz * 1.7 }, facing({ x: grid.dx, z: grid.dz }, { x: 0, z: 0 }));
      },
    },
    desk(3, "hack"),
    desk(4, "hack"),
    {
      secs: 3, room: 4, to: { x: mid(wires!.x) - 1.2, z: mid(wires!.z) }, side: [0.3, STEP[wires!.face][1]],
      step(k) {
        g.wires!.set(ease((k - 0.2) / 0.6));
        put({ x: wires!.x - 1.4, z: wires!.z - 0.1 }, facing({ x: -1.4, z: -0.1 }, { x: 0, z: 0.4 }), "talk");
      },
    },
    {
      secs: 4.2, room: 6, to: { x: mid(12.6), z: mid(3.6) }, side: [-1, 0.25],
      step(k, dt) {
        // He comes by, stops level with the pillar, looks the other way for a second, and walks on. Behind it, nobody breathes.
        const x = g.guards[HALL];
        const t = k * 4.2;
        const pace = dt * (1.25 / (x.speed * DIFFICULTY[g.difficulty].speed));
        if (t > 1.35 && t < 2.5) {
          x.rest = 1;
          x.yaw += turn(-Math.PI / 2 - x.yaw) * Math.min(1, dt * 5);
        } else x.rest = 0;
        g.patrol(x, pace);
        const go = ease((t - 3.75) / 0.45); // only now
        put({ x: 10.75 + 0.3 * go, z: 3.05 }, -Math.PI / 2, "walk", go * (1 - go) * 3);
      },
    },
    {
      secs: 2.8, room: 6, to: { x: mid(vault.x + vault.dx * 0.9), z: mid(vault.z) }, side: [vault.dx, 0.5],
      step(k) {
        g.doors.get(7)!.move(0.4 * ease((k - 0.3) / 0.7));
        put({ x: hall.x - 0.1, z: vault.z + 0.9 }, facing({ x: vault.dx, z: 0.9 }, { x: 0, z: 0 }), "show");
      },
    },
  ];

  // The picture they unsealed: a framed painting, kept inside the wall. Two steel panels part, and it comes out.
  const { mesh } = g.screen;
  const out = V(0, 0, 1).applyQuaternion(mesh.quaternion);
  const frame = hidden(picture, card.name);
  frame.root.position.copy(mesh.position).addScaledVector(out, 0.03).setY(1.72);
  frame.root.quaternion.copy(mesh.quaternion);
  frame.step(0);
  frame.root.visible = false;
  g.scene.add(frame.root);
  void g.finish.compile(); // the picture's shaders are built during the replay, so that nothing stutters when it appears

  const dark = () => g.onScreen((ctx) => {
    ctx.fillStyle = "#071019";
    ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  });

  let start = 0;
  const marks = shots.map((s) => ((start += s.secs), start - s.secs));
  const total = start;
  const cams = shots.map((s) => perch(g, s.room, s.to, s.side));
  const outside = V(mid(vault.x + vault.dx * 2.2), 1.75, mid(vault.z));
  const inside = mesh.position.clone().addScaledVector(out, 4.5);
  const HALL = 3;
  const LINE = 7.8; // seconds after the vault begins to open
  const name = mesh.position.clone().addScaledVector(out, 0.4).setY(0.58); // the brass plate
  const plate = name.clone().addScaledVector(out, 1.3).setY(0.9);
  const reads = Math.max(32, (2 * Math.atan(0.72 / 1.3 / g.camera.aspect) * 180) / Math.PI); // all of it, in a narrow window too
  let back = 0; // when HQ had finished
  g.heard = false;
  const waiting = g.guards.map((x) => x.gone);
  const asleep = g.guards.map((x) => x.mode);
  const lying = g.guards.map((x) => x.who.down.k);
  g.guards.forEach((x, i) => (x.gone = i !== HALL)); // only the one in the hall is in the film, on his round
  const shown = () => g.guards.forEach((x) => (x.who.root.visible = x.fan.visible = !x.gone));
  shown();
  g.setCard(drawCard(card, agentId, true));
  g.lights(false); // the cameras saw it in the dark, in green
  const goggles = g.goggles;
  g.goggles = true;
  /** As he was before the agent came: awake, on his round. */
  const wake = (x: (typeof g.guards)[number]) => {
    x.mode = "round";
    x.who.down.k = 0;
    g.resetGuard(x);
  };
  let now = -1;
  let opened = false;
  return g.film((t, dt) => {
    if (t < total) {
      const i = marks.findLastIndex((x) => t >= x);
      const s = shots[i];
      if (i !== now) {
        now = i;
        if (i === 5) {
          wake(g.guards[HALL]);
          g.guards[HALL].z = mid(1.75); // just a few steps before the pillar
        }
        cue("shot", i);
        g.sound.use();
      }
      const k = (t - marks[i]) / s.secs;
      agent.root.visible = true;
      s.step(k, dt);
      aim(g, cams[i], V(s.to.x, 1.05, s.to.z), 56 - 10 * k);
      if (i === 0) {
        g.card!.visible = true;
        agent.root.updateMatrixWorld();
        agent.hand.getWorldPosition(g.card!.position).add(V(0, 0.1, 0));
        g.card!.quaternion.copy(g.camera.quaternion);
      } else g.card!.visible = false;
      return false;
    }
    const v = t - total;
    if (now < shots.length) {
      now = shots.length;
      cue("vault");
      dark();
      g.lights(true); // the job is done: PIA gives the building its light back
      g.sound.vault();
      agent.root.visible = g.card!.visible = false;
      g.doors.get(2)!.move(1);
      g.wires!.set(1);
      g.guards.forEach((x) => (x.gone = true));
      shown();
    }
    g.doors.get(7)!.move(0.4 + 0.6 * ease(v / 2.2));
    const k = ease((v - 1.6) / 3.2);
    const at = outside.clone().lerp(inside, k);
    at.y = 1.75 + Math.sin(k * Math.PI) * 0.45 - 0.12 * k;
    // HQ waits until the lamp is steady. At its one question the camera goes to the plate, stays there until HQ has finished, and backs off again.
    const s = v - LINE;
    if (s > 0) cue("sign");
    if (!back && ((g.heard && s > 13) || s > 18)) back = v;
    const close = ease((s - 8.5) / 2.5) * (back ? 1 - ease((v - back) / 1.5) : 1);
    aim(g, at.lerp(plate, close), mesh.position.clone().setY(1.38).lerp(name, close), 72 - 12 * k + (reads - 60) * close);
    g.dim = 1 - 0.34 * close;
    frame.root.visible = true;
    mesh.visible = false;
    frame.step(v - 3.4);
    if (v > 3.4 && !opened) (opened = true), g.sound.door();
    if (!back || v < back + 1.7) return false;
    cue("end");
    return true;
  }, () => {
    g.guards.forEach((x, i) => ((x.gone = waiting[i]), (x.mode = asleep[i]), (x.who.down.k = lying[i])));
    g.goggles = goggles;
    g.dim = 1;
    g.lights(true, true);
    g.doors.forEach((d) => d.move(d.k));
    aim(g, inside.clone().setY(1.63), mesh.position.clone().setY(1.38), 60);
    frame.root.visible = true;
    mesh.visible = false;
    frame.step(99);
    dark();
    agent.root.visible = g.card!.visible = false;
    cue("end");
  });
}

/** Mission 02's ending: seven seconds on the pad, then all the way to orbit. t = 0 is ignition; it starts `before` seconds earlier. */
export function fly(g: Game, stages: number, name: string, before = 3) {
  const cue = cues(g);
  let knocked = false;
  const rocket = g.rocket!;
  const home = rocket.root.position.clone();
  g.lights(true, true);
  g.makeSky().show(true);
  if (g.stars) g.stars.visible = false;
  rocket.split(stages);
  rocket.name(name, (9.05 - 0.95) / stages - 0.25 > 1.2 ? (9.05 - 0.95) / stages - 0.1 : 1.6);
  const fog = g.scene.fog as THREE.Fog;
  [fog.near, fog.far] = [1e5, 1e6];
  [g.camera.near, g.camera.far] = [0.25, 9000];
  g.guards.forEach((x) => (x.fan.visible = false));
  const over = IGNITION + CLIMB;
  const [from, to] = [V(), V()];
  const ground = V(home.x - 40, GROUND + 2.4, home.z + 9);
  let sent = -1;
  let loud = false;
  g.finish.hot(true);
  return g.film((clock) => {
    const t = clock - before;
    const loose = rocket.fly(Math.max(0, t));
    const f = flightAt(t, stages);
    const middle = rocket.centre;
    const height = middle.y - GROUND;
    g.dim = 0.5 + 0.5 * ease((height - 20) / 60); // down in the silo everything is white: less light, and the fire is what lights it
    if (t > 0) cue("ignition");
    if (t > 0 && !loud) {
      loud = true;
      if (t < over) g.sound.launch(over - t);
    }
    if (t > IGNITION) cue("liftoff");
    if (height > 14) cue("tower");
    if (f.share > 0.27) cue("maxq");
    if (loose) {
      cue("stage", loose);
      g.sound.clank();
    }
    if (t > over) cue("cutoff");
    if (t > over + 1.5) cue("orbit");
    const now = rocket.release(t - over);
    if (now) cue(now);
    if (t > over + KNOCK && !knocked) {
      knocked = true;
      if (t < over + KNOCK + 1) g.sound.signal(); // not when it was skipped
    }
    if (t > over + ORBIT) cue("end");

    // The director: from the pad, from the ground, and then beside the rocket all the way up, without another cut.
    const auto = t < IGNITION + 3.2 ? "pad" : t < IGNITION + 8 ? "tower" : t < over ? "chase" : "orbit";
    const cam = t >= over ? "orbit" : g.cam || auto;
    if (cam === "pad") aim(g, V(home.x - 5, -3.4, home.z + 3.4), V(home.x, Math.min(middle.y - 4 + Math.min(4, Math.max(0, t)), 60), home.z), 72);
    else if (cam === "tower") {
      const d = ground.distanceTo(middle);
      aim(g, ground, middle.clone().add(V(0, Math.max(0, 7 - height * 0.2), 0)), Math.max(5, Math.min(52, (2 * Math.atan(19 / d) * 180) / Math.PI)));
    } else if (cam === "rocket") {
      rocket.mount(from, to);
      g.camera.up.copy(from).sub(middle).setY(0).normalize();
      g.camera.position.copy(from);
      g.camera.lookAt(to);
      if (g.camera.fov !== 78) (g.camera.fov = 78), g.camera.updateProjectionMatrix();
    } else {
      const s = t - over; // below zero while it still climbs
      const slow = Math.max(0, Math.min(3, s - 12)); // from 12 to 15 seconds it comes to rest: stillness is the scare
      const a = 2.35 + Math.min(12, s) * 0.03 + 0.03 * (slow - (slow * slow) / 6);
      const near = ease((s - 1) / 5); // from the whole rocket to the satellite
      const wings = ease((s - 9) / 4.5); // and closer still while the wings unfold
      const calm = ease((s + 9) / 9); // on the way up from further away, and more from the side
      const far = 29 - 11 * calm - 5 * near - 4.2 * wings - 1 * ease((s - 15) / 7);
      const at = middle.clone().add(V(0, -3.5 * (1 - calm) + 0.6, 0)).lerp(rocket.satellite.centre, 0.72 * near + 0.24 * wings);
      const above = 1 - ease((t - IGNITION - 9.5) / 7); // first looking down on the base it has just left
      const steep = 0.38 + 0.24 * calm + 1.7 * above;
      aim(g, at.clone().add(V(Math.cos(a) * far * 0.8, far * steep, Math.sin(a) * far * 0.8)), at, 58);
    }
    // The cameras on the ground stand on what is shaking; the one on the hull until the air is thin.
    if (!g.still && cam !== "chase" && cam !== "orbit" && t > 0 && t < over) {
      const k = cam === "rocket" ? 0.2 * (1 - ease((f.share - 0.2) / 0.15)) : t < IGNITION ? 0.5 + (0.5 * t) / IGNITION : 1 - ease((t - IGNITION) / 4);
      const [p, q] = [t * 2 * Math.PI * 11, t * 2 * Math.PI * 17];
      g.camera.position.add(V(Math.sin(p) * 0.6 + Math.sin(q + 1) * 0.4, Math.sin(p + 2) * 0.5 + Math.sin(q) * 0.5, Math.sin(q + 4) * 0.6 + Math.sin(p + 5) * 0.4).multiplyScalar(0.05 * k));
      g.camera.rotateX(0.006 * k * Math.sin(q + 2)).rotateY(0.006 * k * Math.sin(p + 3));
    }
    g.sky!.step(Math.max(0, height), f.share, g.camera.position, clock);
    const flame = V(0, -1.6, 0).applyQuaternion(rocket.root.quaternion).add(rocket.root.position);
    g.finish.haze.at.copy(flame);
    g.finish.hot(t > 0.2 && t < over);
    if (Math.abs(t - sent) > 0.1) {
      sent = t;
      g.emit({ type: "flight", t, cam });
    }
    return false; // stays in orbit until the student leaves
  });
}

export const FLIGHT_SKIP = IGNITION + CLIMB; // seconds after ignition
export const ORBIT_SKIP = ORBIT + 0.1; // and from there to the flight log
