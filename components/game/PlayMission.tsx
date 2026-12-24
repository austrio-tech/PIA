"use client";

// A mission as a game: the 3D building (lib/game/engine.ts), real Python in the browser (lib/game/python.ts), and
// everything on top of them. Progress and code are kept in this browser only; the server just gets the debrief code.

import { useCallback, useEffect, useRef, useState } from "react";
import { submitDebrief } from "@/app/actions/missions.ts";
import { useI18n } from "@/components/LangProvider.tsx";
import { Rich } from "@/components/Markdown.tsx";
import type { Lang } from "@/lib/i18n/index.ts";
import type { Game, GameEvent } from "@/lib/game/engine.ts";
import { levelFor } from "@/lib/game/levels.ts";
import { PythonRunner } from "@/lib/game/python.ts";
import { drawTerm, Term } from "@/lib/game/term.ts";
import { Terminal, type GuidePart } from "./Terminal.tsx";

type Phase = "brief" | "play" | "paused" | "terminal" | "caught" | "finale" | "done";
type Saved = { base: string; main: string; opened: number };
const SCREEN = { columns: 84, lines: 34 };

/** A short mark of main.py as issued: saved code is only used with the copy it was written for. */
function mark(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return `${s.length}-${h.toString(36)}`;
}

function read(key: string, base: string): Saved | null {
  try {
    const s = JSON.parse(localStorage.getItem(key) ?? "null") as Saved | null;
    return s && s.base === base && typeof s.main === "string" && Number.isInteger(s.opened) ? s : null;
  } catch {
    return null;
  }
}

export function PlayMission({ slug, number, title, agentId, files, guide, guideLang }: {
  slug: string;
  number: string;
  title: string;
  agentId: string;
  files: Record<string, string>;
  guide: GuidePart[];
  guideLang: Lang;
}) {
  const { t } = useI18n();
  const p = t.play;
  const words = p.levels[slug as keyof typeof p.levels];
  const level = levelFor(slug)!;
  const total = level.terminals.length;
  const blank = files["main.py"];
  const storeKey = `pia_play:${agentId}:${slug}`;

  const canvas = useRef<HTMLCanvasElement>(null);
  const game = useRef<Game | null>(null);
  const python = useRef<PythonRunner | null>(null);
  const phaseRef = useRef<Phase>("brief");
  const arrow = useRef<HTMLSpanElement>(null);

  const [phase, setPhaseState] = useState<Phase>("brief");
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState<"" | "noGraphics" | "crashed">("");
  const [boot, setBoot] = useState<"wait" | "ready" | "failed">("wait");
  const [main, setMain] = useState(blank);
  const [opened, setOpened] = useState(0);
  const [near, setNear] = useState<number | null>(null);
  const [alarm, setAlarm] = useState(0);
  const [metres, setMetres] = useState<number | null>(null);
  const [crouch, setCrouch] = useState(false);
  const [sound, setSound] = useState(true);
  const [lock, setLock] = useState(0);
  const [touch, setTouch] = useState(false);
  const [sure, setSure] = useState(false);
  const [code, setCode] = useState("");
  const [log, setLog] = useState<{ ok?: string; error?: string } | null>(null);
  const mainRef = useRef(blank);
  const openedRef = useRef(0);

  const setPhase = useCallback((x: Phase) => {
    phaseRef.current = x;
    setPhaseState(x);
  }, []);

  const save = useCallback(
    (m: string, n: number) => {
      mainRef.current = m;
      openedRef.current = n;
      setMain(m);
      setOpened(n);
      try {
        localStorage.setItem(storeKey, JSON.stringify({ base: mark(blank), main: m, opened: n } satisfies Saved));
      } catch {
        // private window or full storage: the game still works, it just won't be remembered
      }
    },
    [blank, storeKey],
  );

  const watchBoot = useCallback((runner: PythonRunner) => {
    setBoot("wait");
    runner.ready.then(() => setBoot("ready"), (e) => {
      console.error("[game] Python:", e);
      if (python.current === runner) setBoot("failed");
    });
  }, []);

  useEffect(() => {
    setTouch(matchMedia("(pointer: coarse)").matches && !matchMedia("(any-pointer: fine)").matches);
    const saved = read(storeKey, mark(blank));
    const from = Math.max(0, Math.min(total, saved?.opened ?? 0));
    if (saved) save(saved.main, from);
    const runner = new PythonRunner(files);
    python.current = runner;
    watchBoot(runner);

    let gone = false;
    const onEvent = (e: GameEvent) => {
      if (e.type === "near") setNear(e.lock);
      else if (e.type === "alarm") setAlarm(e.level);
      else if (e.type === "crouch") setCrouch(e.on);
      else if (e.type === "way") {
        setMetres(e.metres);
        if (arrow.current) arrow.current.style.transform = `rotate(${-e.angle}rad)`;
      } else if (e.type === "caught") setPhase("caught");
      else if (e.type === "unlocked" && phaseRef.current === "play") {
        game.current?.pause();
        setPhase("paused");
      } else if (e.type === "use") {
        game.current?.pause();
        setLock(e.lock);
        setPhase("terminal");
      }
    };
    import("@/lib/game/engine.ts")
      .then(({ Game }) => {
        if (gone) return;
        const probe = document.createElement("canvas").getContext("webgl2");
        if (!probe) return setBroken("noGraphics");
        probe.getExtension("WEBGL_lose_context")?.loseContext();
        game.current = new Game(canvas.current!, level, from, onEvent);
        if (process.env.NEXT_PUBLIC_GAME_PEEK) (window as unknown as { __game: Game }).__game = game.current;
        setLoaded(true);
      })
      .catch((e) => {
        console.error("[game]", e);
        setBroken("crashed");
      });
    return () => {
      gone = true;
      game.current?.dispose();
      game.current = null;
      runner.dispose();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The rocket wears the name the student gives it. The same rule as the mission: 1 to 9 plain characters.
  const rocketName = opened ? (main.match(/^rocket_name\s*=\s*(["'])([ -~]{1,40}?)\1/m)?.[2].trim() ?? "") : "";
  useEffect(() => {
    if (loaded) game.current?.nameRocket(rocketName.slice(0, 9));
  }, [loaded, rocketName]);

  const go = useCallback(() => {
    setPhase("play");
    game.current?.play();
  }, [setPhase]);

  useEffect(() => {
    // Without a captured mouse there is no "mouse let go" to pause on, so Esc and P are heard here too.
    const key = (e: KeyboardEvent) => {
      if (phaseRef.current === "play" && (e.code === "Escape" || e.code === "KeyP")) {
        game.current?.pause();
        setPhase("paused");
      }
    };
    const away = () => {
      if (document.hidden && phaseRef.current === "play") {
        game.current?.pause();
        setPhase("paused");
      }
    };
    window.addEventListener("keydown", key);
    document.addEventListener("visibilitychange", away);
    return () => {
      window.removeEventListener("keydown", key);
      document.removeEventListener("visibilitychange", away);
    };
  }, [setPhase]);

  const check = useCallback(async (m: string) => {
    try {
      const r = await python.current!.check(m);
      const s = game.current?.sound;
      if (r.tests.some((x) => x.outcome !== "passed")) s?.use();
      return r;
    } catch (e) {
      python.current?.restart();
      if (python.current) watchBoot(python.current);
      throw e;
    }
  }, [watchBoot]);

  const solved = () => {
    const n = openedRef.current + 1;
    if (lock !== n) return;
    save(mainRef.current, n);
    game.current?.sound.good();
    game.current?.solve(n);
  };

  async function finale(c: string) {
    setCode(c);
    setPhase("finale");
    const g = game.current!;
    const term = new Term(SCREEN.columns, SCREEN.lines);
    const font = getComputedStyle(document.body).getPropertyValue("--code") || "monospace";
    let drawn = -1;
    let ended = false;
    const draw = () => {
      if (term.version !== drawn) g.onScreen((ctx) => drawTerm(ctx, term, font));
      drawn = term.version;
    };
    draw();
    g.watch(true);
    const timer = setInterval(draw, 40);
    try {
      // The finale ends with "now run pytest and enter the code": the game does that part itself.
      await python.current!.play(mainRef.current, SCREEN, (s) => {
        if (ended) return;
        term.write(s);
        if (!term.cutAt("ONE LAST STEP")) return;
        ended = true;
        python.current?.skip();
      });
    } catch (e) {
      console.error("[game] finale", e);
    }
    clearInterval(timer);
    if (!game.current) return; // left the page
    term.write("\n".repeat(5)); // room for the bar at the bottom
    draw();
    await g.launch(); // only where there is a rocket
    if (!game.current) return;
    setPhase("done");
    if (log?.ok) return;
    const fd = new FormData();
    fd.set("slug", slug);
    fd.set("code", c);
    setLog(null);
    try {
      setLog((await submitDebrief(undefined, fd)) ?? { error: p.logFailed });
    } catch {
      setLog({ error: p.logFailed });
    }
  }

  const startOver = () => {
    save(mainRef.current, 0);
    location.reload();
  };

  const saveFile = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([mainRef.current], { type: "text/x-python" }));
    a.download = "main.py";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const toggleSound = () => {
    game.current?.sound.set(!sound);
    setSound(!sound);
  };

  const mood = alarm > 0.6 ? "spotted" : alarm > 0.05 ? "noticed" : "hidden";
  const doors = new Set(level.terminals.map((x) => x.lock).filter((n) => n <= opened));
  const menu = phase === "brief" || phase === "paused";

  return (
    <div className="game">
      <canvas ref={canvas} aria-label={words.canvasLabel} />

      {phase === "play" && (
        <div className="game-hud">
          <div className="game-goal">
            <small>{words.locks(opened, total)}</small>
            <b>{words.goals[opened]}</b>
            <span className="game-way">
              <span ref={arrow} className="game-arrow" aria-hidden>▲</span>
              {metres !== null && p.metres(metres)}
            </span>
          </div>
          <div className={`game-mood ${mood}`} role="status">
            <span className="game-meter"><span style={{ width: `${Math.round(alarm * 100)}%` }} /></span>
            {p[mood]}
            {crouch && <em>{p.crouching}</em>}
          </div>
          <span className="game-dot" aria-hidden />
          {near !== null && <div className="game-use"><kbd>E</kbd> {p.useIt}</div>}
        </div>
      )}
      {phase === "play" && alarm > 0.05 && <div className="game-edge" style={{ opacity: alarm }} aria-hidden />}

      {menu && (
        <div className="game-menu">
          <div className="game-card">
            <div className="eyebrow">{p.eyebrow(number)}</div>
            <h1><bdi>{title}</bdi></h1>
            {broken || touch ? (
              <p className="notice error">{broken ? p[broken] : p.noKeyboard}</p>
            ) : (
              <>
                {phase === "paused" ? <p className="muted">{p.paused}</p> : words.brief.map((x) => <p key={x}><Rich text={x} /></p>)}
                <div className="game-cols">
                  <ul>{p.rules.map((x) => <li key={x}><Rich text={x} /></li>)}</ul>
                  <dl aria-label={p.keysTitle}>
                    {([["W A S D", p.keys.move], [p.mouse, p.keys.look], ["← →", p.keys.turn], ["E", p.keys.use], ["C", p.keys.crouch], ["Shift", p.keys.run], ["Esc", p.keys.pause]] as const).map(([k, v]) => (
                      <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>
                    ))}
                  </dl>
                </div>
              </>
            )}
            <div className="actions">
              {!broken && !touch && (
                <button type="button" className="btn btn-primary" onClick={go} disabled={!loaded} autoFocus>
                  {phase === "paused" || opened > 0 ? p.resume : words.start}
                </button>
              )}
              {!broken && !touch && <button type="button" className="btn" onClick={toggleSound}>{sound ? p.soundOn : p.soundOff}</button>}
              {(broken || touch) && <a className="btn" href={`/guide/${slug}`}>{t.dash.guide}</a>}
              <a className="btn" href="/dashboard">{p.leave}</a>
            </div>
            {!broken && !touch && opened > 0 && (
              sure
                ? <p className="small">{p.startOverSure} <button type="button" className="btn btn-small" onClick={startOver}>{p.startOver}</button></p>
                : <button type="button" className="linklike small" onClick={() => setSure(true)}>{p.startOver}</button>
            )}
            {!broken && !touch && (
              <p className="muted small" role="status">
                {boot === "ready" ? p.bootReady : boot === "wait" ? p.booting : p.bootFailed}{" "}
                {boot === "failed" && (
                  <button type="button" className="linklike" onClick={() => { python.current!.restart(); watchBoot(python.current!); }}>{p.retry}</button>
                )}
              </p>
            )}
          </div>
        </div>
      )}

      {phase === "caught" && (
        <div className="game-menu caught">
          <div className="game-card small-card" role="alertdialog" aria-label={p.caughtTitle}>
            <h1>{p.caughtTitle}</h1>
            <p>{words.caughtText}</p>
            <button type="button" className="btn btn-primary" autoFocus onClick={() => { game.current?.toCheckpoint(); go(); }}>{p.caughtGo}</button>
          </div>
        </div>
      )}

      {phase === "terminal" && (
        <Terminal
          key={lock}
          slug={slug}
          lock={lock}
          main={main}
          blank={blank}
          solved={doors.has(lock)}
          starting={boot === "wait"}
          guide={guide}
          guideLang={guideLang}
          check={check}
          onMain={(m) => save(m, openedRef.current)}
          onSolved={solved}
          onRunFinal={(c) => void finale(c)}
          onClose={go}
        />
      )}

      {phase === "finale" && (
        <button type="button" className="btn btn-small game-skip" onClick={() => { python.current?.skip(); game.current?.skipLaunch(); }}>{p.skip}</button>
      )}

      {phase === "done" && (
        <div className="game-done" role="dialog" aria-label={p.doneTitle}>
          <div>
            <b>{p.doneTitle}</b>
            <span className="muted">{p.code}: <code dir="ltr">{code}</code></span>
            {!log && <span className="muted" role="status">{p.logging}</span>}
            {log?.ok && <span className="game-pass" role="status">{log.ok}</span>}
            {log?.error && <span className="game-fail" role="alert">{log.error}</span>}
          </div>
          <div className="actions">
            <a className="btn btn-primary" href="/dashboard">{p.leave}</a>
            <button type="button" className="btn" onClick={saveFile} title={p.saveWhy}><Rich text={p.saveFile} /></button>
            <button type="button" className="btn" onClick={startOver}>{p.again}</button>
          </div>
        </div>
      )}
    </div>
  );
}
