// The scenes the game plays by itself: the card printer, "show me your card", the break-in as security cameras saw it, and
// the flight. Each one moves the engine's own building, people and camera. What it says and shows on the page is up to
// PlayMission.tsx, which listens for the cues.

import * as THREE from "three";
import { drawCard } from "./card.ts";
import { type Game, EYE, turn } from "./engine.ts";
import type { Pose } from "./people.ts";
import { CELL, type Dir, type Spot } from "./levels.ts";
import { CLIMB, flightAt, IGNITION, ORBIT } from "./rocket.ts";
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

/** At a door: the left arm comes up, and its screen links to the lock. It stays up when the film is over. */
export function raiseArm(g: Game, door: number) {
  const { wrist } = g;
  const t0 = g.level.terminals[door - 1];
  const to = { x: mid(t0.x), z: mid(t0.z) };
  wrist.root.visible = true;
  g.sound.use();
  let said = false;
  let drawn = -1;
  return g.film((t, dt) => {
    g.yaw += turn(facing(g, to) - g.yaw) * Math.min(1, dt * 7);
    g.pitch += (-0.04 - g.pitch) * Math.min(1, dt * 7);
    g.place();
    // Up, then the other hand taps the glass, and the link starts.
    const tap = t < 0.7 || t > 1.75 ? 0 : t < 1 ? ((t - 0.7) / 0.3) * 0.6 : t < 1.15 ? 0.6 + ((t - 1) / 0.15) * 0.4 : Math.max(0, 1 - (t - 1.15) / 0.6);
    wrist.pose(Math.min(1, t / 0.85), g.clock, tap);
    if (t - drawn > 0.06) {
      drawn = t;
      wrist.draw((ctx, w, h) => drawLink(ctx, w, h, door, "link", Math.max(0, Math.min(1, (t - 1.15) / 0.8))));
    }
    if (t > 1.15 && !said) {
      said = true;
      g.sound.beep();
    }
    return t > 2.05;
  });
}

/** And down again: with the good news first, if the door is open now. */
export function lowerArm(g: Game, door: number, open: boolean) {
  const { wrist } = g;
  const wait = open ? 1.1 : 0;
  let drawn = -1;
  return g.film((t) => {
    if (open && t < 0.7 && t - drawn > 0.06 && (drawn = t) >= 0) wrist.draw((ctx, w, h) => drawLink(ctx, w, h, door, "open", Math.min(1, t / 0.5)));
    wrist.pose(1 - Math.max(0, Math.min(1, (t - wait) / 0.5)), g.clock);
    return t > wait + 0.5;
  }, () => {
    wrist.root.visible = false;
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

/** Training, caught by a guard: they walk up, the agent shows the card, and hears what a real mission would have cost. */
export function askedByGuard(g: Game) {
  const cue = cues(g);
  const guard = g.guards[g.culprit];
  const way = g.world.route({ x: cellOf(guard.x), z: cellOf(guard.z) }, { x: cellOf(g.x), z: cellOf(g.z) }) ?? [];
  let here = 0;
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
    guard.who.head.rotation.y = 0;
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
  const door = (n: number) => {
    const z = g.level.map.findIndex((r) => r.includes(String(n)));
    const x = g.level.map[z].indexOf(String(n));
    const [dx, dz] = Object.values(STEP).find(([a, b]) => g.world.room(x + a, z + b) === n - 1)!;
    return { x, z, dx, dz };
  };
  const grid = door(2);
  const vault = door(7);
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
      secs: 3.2, room: 6, to: { x: mid(9), z: mid(4) }, side: [-1, 0.2],
      step(k, dt) {
        for (const x of g.guards) g.patrol(x, dt);
        put({ x: 3 + k * 1.6, z: 4 }, -Math.PI / 2, "walk", 0.8); // on the other side of the hall, behind the crates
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

  // The picture they unsealed, line by line, in gold.
  const { mesh } = g.screen;
  const out = V(0, 0, 1).applyQuaternion(mesh.quaternion);
  const right = V(1, 0, 0).applyQuaternion(mesh.quaternion);
  const spots = picture.flatMap((row, y) => [...row].flatMap((c, x) => (c === "#" ? [{ x, y }] : [])));
  const [left, wide] = [Math.min(...spots.map((s) => s.x)), Math.max(...spots.map((s) => s.x))];
  const size = 6.1 / Math.max(1, wide - left + 1);
  const gold = new THREE.InstancedMesh(
    new THREE.BoxGeometry(size * 0.92, size * 1.7, size * 1.1),
    new THREE.MeshStandardMaterial({ color: 0xffc04a, metalness: 1, roughness: 0.24, emissive: 0xd8860b, emissiveIntensity: 0.55, envMapIntensity: 3 }), Math.max(1, spots.length),
  );
  gold.frustumCulled = false;
  gold.visible = false;
  gold.castShadow = true;
  g.scene.add(gold);
  const places = spots.map((s) => mesh.position.clone().addScaledVector(out, 0.34).addScaledVector(right, (s.x - (left + wide) / 2) * size).add(V(0, (6.9 - s.y) * size * 1.85 + 0.1, 0)));
  const m = new THREE.Matrix4();
  const sign = (t: number) => {
    gold.visible = true;
    places.forEach((p, i) => {
      const k = ease((t - ((spots[i].x - left) / (wide - left + 1)) * 1.7 - ((i * 7) % 5) * 0.05) / 0.7);
      m.makeRotationY((1 - k) * 3 + Math.atan2(out.x, out.z));
      m.setPosition(p.x + out.x * (1 - k) * 1.4, p.y * k + 0.08 * (1 - k), p.z + out.z * (1 - k) * 1.4);
      gold.setMatrixAt(i, k > 0 ? m : m.makeScale(0, 0, 0));
    });
    gold.instanceMatrix.needsUpdate = true;
  };
  void g.finish.compile(); // the sign's shader is built during the replay, so that it doesn't stutter when it appears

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
  const waiting = g.guards.map((x) => x.gone);
  g.guards.forEach((x, i) => (x.gone = i < 4));
  const shown = () => g.guards.forEach((x) => (x.who.root.visible = x.fan.visible = !x.gone));
  shown();
  g.setCard(drawCard(card, agentId, true));
  g.lights(false); // the cameras saw it in the dark, in green
  const goggles = g.goggles;
  g.goggles = true;
  let now = -1;
  return g.film((t, dt) => {
    if (t < total) {
      const i = marks.findLastIndex((x) => t >= x);
      const s = shots[i];
      if (i !== now) {
        now = i;
        if (i === 5) for (const x of g.guards.slice(4)) g.resetGuard(x); // both on their round, in view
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
    aim(g, at, mesh.position.clone().setY(1.75 - 0.95 * k), 72);
    if (v > 2.6) {
      if (v < 6.6) sign(v - 2.6);
      if (v > 2.9) cue("sign");
    }
    if (v > 6.2) cue("end");
    return v > 6.6;
  }, () => {
    g.guards.forEach((x, i) => (x.gone = waiting[i]));
    g.goggles = goggles;
    g.lights(true, true);
    g.doors.forEach((d) => d.move(d.k));
    aim(g, inside.clone().setY(1.63), mesh.position.clone().setY(0.8), 72);
    sign(99);
    dark();
    agent.root.visible = g.card!.visible = false;
    cue("end");
  });
}

/** Mission 02's ending: seven seconds on the pad, then all the way to orbit. t = 0 is ignition; it starts `before` seconds earlier. */
export function fly(g: Game, stages: number, name: string, before = 3) {
  const cue = cues(g);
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
    if (t > 0) cue("ignition");
    if (t > 0 && !loud) {
      loud = true;
      if (t < over) g.sound.launch(over - t);
    }
    if (t > IGNITION) cue("liftoff");
    if (height > 14) cue("tower");
    if (f.share > 0.22) cue("maxq");
    if (loose) {
      cue("stage", loose);
      g.sound.clank();
    }
    if (t > over) cue("cutoff");
    if (t > over + 1.5) cue("orbit");
    const now = rocket.release(t - over);
    if (now) cue(now);
    if (t > over + ORBIT) cue("end");

    const auto = t < IGNITION + 2.6 ? "pad" : t < IGNITION + 7.5 ? "tower" : t < over ? "rocket" : "orbit";
    const cam = t >= over ? "orbit" : g.cam || auto;
    if (cam === "pad") aim(g, V(home.x - 5, -3.4, home.z + 3.4), V(home.x, Math.min(middle.y - 4 + Math.min(4, Math.max(0, t)), 60), home.z), 72);
    else if (cam === "tower") {
      const d = ground.distanceTo(middle);
      aim(g, ground, middle.clone().add(V(0, Math.max(0, 7 - height * 0.4), 0)), Math.max(5, Math.min(46, (2 * Math.atan(15 / d) * 180) / Math.PI)));
    } else if (cam === "rocket") {
      rocket.mount(from, to);
      g.camera.up.copy(from).sub(middle).setY(0).normalize();
      g.camera.position.copy(from);
      g.camera.lookAt(to);
      if (g.camera.fov !== 78) (g.camera.fov = 78), g.camera.updateProjectionMatrix();
    } else {
      const a = 2.35 + Math.min(11, t - over) * 0.045 + Math.max(0, t - over - 11) * 0.008;
      const near = ease((t - over - 1) / 5); // from the whole rocket to the satellite
      const wings = ease((t - over - 6.2) / 4); // and closer still while the wings unfold
      const far = 17 - 5.5 * near - 4.7 * wings;
      const at = middle.clone().add(V(0, 0.6, 0)).lerp(rocket.satellite.centre, 0.72 * near + 0.24 * wings);
      aim(g, at.clone().add(V(Math.cos(a) * far * 0.8, far * 0.62, Math.sin(a) * far * 0.8)), at, 58);
    }
    g.sky!.step(Math.max(0, height), f.share, g.camera.position);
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
