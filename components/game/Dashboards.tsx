"use client";

// What the ending shows on top of the picture: the security replay of mission 01, and mission 02's flight instruments. Every
// number on them comes from the student's own main.py.

import { useMemo } from "react";
import { useI18n } from "@/components/LangProvider.tsx";
import { type Card, drawCard } from "@/lib/game/card.ts";
import type { Facts } from "@/lib/game/python.ts";
import { CLIMB, flightAt, IGNITION } from "@/lib/game/rocket.ts";

const Num = ({ children }: { children: React.ReactNode }) => <bdi dir="ltr" className="game-num">{children}</bdi>;

/** One camera after another; shot 7 is the vault door, 8 the end. */
export function Replay({ facts, shot, card, agentId }: { facts: Facts; shot: number; card: Card | null; agentId: string }) {
  const p = useI18n().t.play;
  const r = p.replay;
  const picture = useMemo(() => (card ? drawCard(card, agentId, true).toDataURL("image/webp", 0.9) : ""), [card, agentId]);
  if (shot >= 8) return <Done picture={picture} name={card?.name ?? ""} />;
  const types = [1, 2, 3, 4].map((n) => facts[`type_of_mystery_${n}`]?.match(/'(\w+)'/)?.[1]).filter(Boolean);
  const lines = [
    { title: r.card, body: <Num>{card?.name}</Num> },
    { title: r.laser, body: <><span className="game-drain"><span /></span><Num>{facts.laser_power}% → 0%</Num></> },
    { title: r.types, body: types.map((x) => <Num key={x}>{x} </Num>) },
    { title: r.keypad, body: <span className="game-keys" dir="ltr">{[...(facts.vault_code ?? "")].map((c, i) => <span key={i} style={{ animationDelay: `${0.25 + i * 0.3}s` }}>{c}</span>)}</span> },
    { title: r.wires, body: <Num><i className="game-wire red" /> {facts.red_wire} &nbsp; <i className="game-wire blue" /> {facts.blue_wire}</Num> },
    { title: r.guards, body: <Num>{facts.guards}</Num> },
    { title: r.key, body: <Num>key_a is {facts.a_is_b === "True" ? "key_b" : "key_c"}</Num> },
    { title: r.vault, body: Number.isFinite(Number(facts.vault_floor)) ? r.floor(Number(facts.vault_floor)) : null },
  ];
  const now = lines[shot];
  return (
    <>
      {shot < 7 && <div className="game-feed" aria-hidden><i /><i /><i /><i /></div>}
      <div className="game-flag"><b className="rec">{r.title}</b> {shot < 7 && r.cam(shot + 1)}</div>
      <div className="game-line" key={shot} role="status"><span>{now.title}</span><strong>{now.body}</strong></div>
      <ol className="game-steps" aria-hidden>{lines.map((_, i) => <li key={i} className={i < shot ? "ok" : i === shot ? "now" : ""} />)}</ol>
    </>
  );
}

function Done({ picture, name }: { picture: string; name: string }) {
  const r = useI18n().t.play.replay;
  return <div className="game-diploma">{picture && <img src={picture} alt={`${r.complete}: ${name}`} />}</div>;
}

function useValues(facts: Facts) {
  const beam = Math.hypot(Number(facts.beam_east) || 0, Number(facts.beam_north) || 0);
  return { stages: Math.max(1, Number(facts.full_stages) || 1), fuel: Number(facts.fuel_tonnes) || 0, beam };
}

export function FlightDeck({ facts, flight, event }: { facts: Facts; flight: { t: number; cam: string }; event: string }) {
  const { t, lang } = useI18n();
  const f = t.play.flight;
  const { stages, fuel, beam } = useValues(facts);
  const now = flightAt(flight.t, stages);
  const n = (x: number, digits = 0) => x.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const path = useMemo(() => {
    const at = (share: number) => `${(4 + share * 212).toFixed(1)},${(84 - (flightAt(IGNITION + share * CLIMB, 1).altitude / 408) * 74).toFixed(1)}`;
    return { all: Array.from({ length: 41 }, (_, i) => at(i / 40)).join(" "), at };
  }, []);
  const [x, y] = path.at(now.share).split(",");
  const gauges = [
    { name: f.altitude, value: n(now.altitude, 1), unit: f.km, k: now.altitude / 408 },
    { name: f.speed, value: n(now.speed), unit: f.kmh, k: now.speed / 27600 },
    { name: f.fuel, value: n(fuel * now.fuel, 1), unit: f.tonnes, k: now.fuel, low: true },
  ];
  return (
    <>
      <div className="game-flag"><b className="rec">{f.title}</b> {f.cams[flight.cam as "pad"] ?? ""}</div>
      <aside className="game-deck" lang={lang}>
        <div className="game-clock">
          <small>{flight.t < IGNITION ? f.countdown : f.time}</small>
          <Num>{flight.t < 0 ? `T-${Math.ceil(-flight.t)}` : flight.t < IGNITION ? "T-0" : `T+${String(now.seconds).padStart(3, "0")}`}</Num>
        </div>
        {gauges.map((g) => (
          <div key={g.name} className="game-gauge">
            <span>{g.name}</span><strong><Num>{g.value}</Num> {g.unit}</strong>
            <span className={`game-bar${g.low && g.k < 0.2 ? " low" : ""}`}><span style={{ width: `${Math.round(g.k * 100)}%` }} /></span>
          </div>
        ))}
        <svg viewBox="0 0 220 90" aria-hidden><polyline points={path.all} /><circle cx={x} cy={y} r="4.5" /></svg>
        <dl>
          <div><dt>{f.course}</dt><dd><Num>{facts.course_total}</Num> {facts.on_course === "True" && f.onCourse}</dd></div>
          <div><dt>{f.signal}</dt><dd><Num>{n(beam, 2)}</Num></dd></div>
          <div><dt>{f.stages}</dt><dd><Num>{stages - now.dropped}</Num></dd></div>
          <div><dt>{f.crew}</dt><dd><Num>{facts.crew_ready}</Num></dd></div>
        </dl>
      </aside>
      {event && <div className="game-line" key={event} role="status"><strong>{event}</strong></div>}
      <p className="game-cams muted small">{f.camHint}</p>
    </>
  );
}

export function FlightLog({ facts }: { facts: Facts }) {
  const f = useI18n().t.play.flight;
  const rows: string[][] = [
    [f.rocket, facts.rocket_name, "str"], [f.fuel, `${facts.fuel_tonnes} t`, "float"], [f.signal, facts.radio_beam, "complex"], [f.crew, facts.crew_ready, "int"],
    [f.fullStages, facts.full_stages, "int"], [f.countdown, `T-${facts.countdown_start}`, "int"], [f.course, facts.course_total, "float"],
  ];
  return (
    <aside className="game-deck game-log">
      <h2>{f.log}</h2>
      <dl>
        {rows.map(([name, value, kind]) => <div key={name}><dt>{name}</dt><dd><Num>{value} <small>{kind}</small></Num></dd></div>)}
        <div className="good"><dt>{f.result}</dt><dd>{f.inOrbit}</dd></div>
      </dl>
    </aside>
  );
}
