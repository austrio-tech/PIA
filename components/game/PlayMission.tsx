"use client";

// A mission as a game: the 3D building (lib/game/engine.ts), real Python in the browser (lib/game/python.ts), and
// everything on top of them. Progress and code are kept in this browser only; the server just gets the debrief code.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { submitDebrief } from "@/app/actions/missions.ts";
import { useI18n } from "@/components/LangProvider.tsx";
import { Rich } from "@/components/Markdown.tsx";
import type { Lang } from "@/lib/i18n/index.ts";
import { type Program, programFor } from "@/lib/game/camera.ts";
import { type Card, cardFrom, drawBoard, drawCard, type Row } from "@/lib/game/card.ts";
import type { Game, GameEvent } from "@/lib/game/engine.ts";
import { type Difficulty, levelFor } from "@/lib/game/levels.ts";
import type { Quality } from "@/lib/game/look.ts";
import { partsOf } from "@/lib/game/mainFile.ts";
import { type Ending, type Facts, PythonRunner } from "@/lib/game/python.ts";
import { CameraHack } from "./CameraHack.tsx";
import { FlightDeck, FlightLog, Replay } from "./Dashboards.tsx";
import { Terminal, type GuidePart } from "./Terminal.tsx";

type Phase = "brief" | "play" | "paused" | "hack" | "camera" | "terminal" | "card" | "caught" | "finale" | "done";
type Hacking = { cam: number; program: Program; live: string; tape: string };
type Films = typeof import("@/lib/game/films.ts");
type Saved = { base: string; main: string; opened: number; room?: number; card?: Card; begun?: boolean }; // begun: the lights have gone out
type Voice = "card" | "guard1" | "guard2" | "camera1" | "camera2" | "vault" | "go" | "liftoff" | "stage" | "orbit" | "wings";
type BoardRow = Omit<Row, "name">;
type BoardBig = Parameters<typeof drawBoard>[4];
type Said = { who: string; text: string };
const QUALITY_KEY = "pia_play_graphics";
const LEVEL_KEY = "pia_play_difficulty";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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
  const { t, lang } = useI18n();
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
  const films = useRef<Films | null>(null);
  const roomRef = useRef(0);
  const cardRef = useRef<Card | null>(null);
  const skipped = useRef(false);
  const fresh = useRef(false); // lock 1 was opened a moment ago: the card is still to be printed
  const news = useRef(0); // the lock that was opened a moment ago: what it moved is still to be shown
  const begun = useRef(false);
  const cue = useRef<(name: string, n?: number) => void>(() => {});

  const [phase, setPhaseState] = useState<Phase>("brief");
  const [loaded, setLoaded] = useState(false);
  const [broken, setBroken] = useState<"" | "noGraphics" | "crashed">("");
  const [boot, setBoot] = useState<"wait" | "ready" | "failed">("wait");
  const [main, setMain] = useState(blank);
  const [opened, setOpened] = useState(0);
  const [near, setNear] = useState<number | null>(null);
  const [busy, setBusy] = useState<"guard" | "camera" | null>(null); // who could still walk in on the agent at that terminal
  const [can, setCan] = useState<"guard" | "camera" | null>(null); // what E does right here, besides terminals
  const [hacking, setHacking] = useState<Hacking | null>(null);
  const programs = useRef(new Map<number, { program: Program; code: string }>()); // the cameras' programs, as the student left them
  const [alarm, setAlarm] = useState(0);
  const [metres, setMetres] = useState<number | null>(null);
  const [crouch, setCrouch] = useState(false);
  const [goggles, setGoggles] = useState(false);
  const [sound, setSound] = useState(true);
  const [lock, setLock] = useState(0);
  const [touch, setTouch] = useState(false);
  const [sure, setSure] = useState(false);
  const [code, setCode] = useState("");
  const [log, setLog] = useState<{ ok?: string; error?: string } | null>(null);
  const [said, setSaid] = useState<Said | null>(null);
  const [caught, setCaught] = useState<{ by: "guard" | "camera"; feed: boolean } | null>(null);
  const [held, setHeld] = useState(false); // the card is out of the printer, or up in front of the agent
  const [quality, setQuality] = useState<Quality>("medium");
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [ear, setEar] = useState<Said | null>(null); // the radio: HQ, and what the agent answers
  const [ending, setEnding] = useState<Ending | null>(null);
  const [shot, setShot] = useState(-1);
  const [flight, setFlight] = useState<{ t: number; cam: string } | null>(null);
  const [event, setEvent] = useState("");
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
        localStorage.setItem(storeKey, JSON.stringify({ base: mark(blank), main: m, opened: n, room: roomRef.current, card: cardRef.current ?? undefined, begun: begun.current } satisfies Saved));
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
    roomRef.current = Math.max(0, Math.min(from, Number.isInteger(saved?.room) ? saved!.room! : from));
    cardRef.current = saved?.card ?? null;
    begun.current = saved ? (saved.begun ?? from > 0) : false;
    const wanted = localStorage.getItem(QUALITY_KEY);
    const graphics: Quality = wanted === "low" || wanted === "high" ? wanted : "medium";
    setQuality(graphics);
    const chosen = localStorage.getItem(LEVEL_KEY);
    const guarded: Difficulty = chosen === "easy" || chosen === "hard" ? chosen : "normal";
    setDifficulty(guarded);
    if (saved) save(saved.main, from);
    const runner = new PythonRunner(files);
    python.current = runner;
    watchBoot(runner);

    let gone = false;
    const onEvent = (e: GameEvent) => {
      if (e.type === "near") (setNear(e.lock), setBusy(e.busy));
      else if (e.type === "can") setCan(e.what);
      else if (e.type === "sleep") {
        setPhase("hack");
        void films.current!.putToSleep(game.current!, e.who).then(() => phaseRef.current === "hack" && goRef.current());
      } else if (e.type === "hack") {
        const g = game.current!;
        g.pause();
        if (!programs.current.has(e.cam)) {
          const program = programFor(slug, e.cam)!;
          programs.current.set(e.cam, { program, code: program.code });
        }
        setHacking({ cam: e.cam, program: programs.current.get(e.cam)!.program, live: g.snap(e.cam, true), tape: g.snap(e.cam, false) });
        setPhase("hack");
        void films.current!.raiseArm(g, films.current!.linkTo(g, { cam: e.cam })).then(() => phaseRef.current === "hack" && setPhase("camera"));
      }
      else if (e.type === "alarm") setAlarm(e.level);
      else if (e.type === "crouch") setCrouch(e.on);
      else if (e.type === "goggles") setGoggles(e.on);
      else if (e.type === "way") {
        setMetres(e.metres);
        if (arrow.current) arrow.current.style.transform = `rotate(${-e.angle}rad)`;
      } else if (e.type === "caught") onCaught.current(e.by);
      else if (e.type === "room") {
        roomRef.current = e.room;
        save(mainRef.current, openedRef.current);
      } else if (e.type === "quality") setQuality(e.quality);
      else if (e.type === "cue") cue.current(e.name, e.n);
      else if (e.type === "flight") setFlight({ t: e.t, cam: e.cam });
      else if (e.type === "unlocked" && phaseRef.current === "play") {
        game.current?.pause();
        setPhase("paused");
      } else if (e.type === "use") {
        game.current?.pause();
        setLock(e.lock);
        if (level.terminals.some((x) => x.lock === e.lock && x.wrist)) {
          setPhase("hack");
          void films.current!.raiseArm(game.current!, films.current!.linkTo(game.current!, { door: e.lock })).then(() => phaseRef.current === "hack" && setPhase("terminal"));
        } else setPhase("terminal");
      }
    };
    Promise.all([import("@/lib/game/engine.ts"), import("@/lib/game/films.ts"), import("@/lib/game/textures.ts").then((x) => x.loadLook()), import("@/lib/game/people.ts").then((x) => x.loadPeople()), level.rocket ? import("@/lib/game/site.ts").then((x) => x.loadOutside()) : null])
      .then(([{ Game }, scenes, look, , outside]) => {
        if (gone) return;
        films.current = scenes;
        const probe = document.createElement("canvas").getContext("webgl2");
        if (!probe) return setBroken("noGraphics");
        probe.getExtension("WEBGL_lose_context")?.loseContext();
        game.current = new Game(canvas.current!, level, from, onEvent, { quality: graphics, difficulty: guarded, room: roomRef.current, look, outside });
        if (cardRef.current) game.current.setCard(drawCard(cardRef.current, agentId));
        if (process.env.NEXT_PUBLIC_GAME_PEEK) Object.assign(window, { __game: game.current, __films: scenes });
        return game.current.warm().then(() => gone || setLoaded(true));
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

  // The radio in the agent's ear: HQ says what is coming, the agent answers. Nobody else hears it, and the game goes on meanwhile.
  const talk = useRef(0); // which conversation is going on: a newer one, or leaving the game, ends it
  const heard = useRef(-1);
  const radio = useCallback(async (n: number, wait = 700) => {
    const mine = ++talk.current;
    const lines = p.radio[slug as keyof typeof p.radio]?.[n];
    const on = () => talk.current === mine && (phaseRef.current === "play" || phaseRef.current === "hack");
    heard.current = n;
    await sleep(wait);
    for (const who of ["hq", "me"] as const) {
      const sound = game.current?.sound;
      if (!lines || !sound || !on()) break;
      setEar({ who: who === "hq" ? p.voice.hq : p.me, text: lines[who] });
      if (who === "hq") sound.squelch();
      const enough = performance.now() + lines[who].length * 48; // time to read it, also when it can't be played
      await sound.say(lang, `${slug}-${n}-${who}`);
      while (on() && performance.now() < enough) await sleep(80);
    }
    if (phaseRef.current === "paused" && talk.current === mine + 1) heard.current = n - 1; // cut off by a pause: once more, from the start
    if (talk.current === mine) setEar(null);
  }, [lang, p, slug]);
  useEffect(() => {
    if (phase === "play" || phase === "hack") return;
    talk.current++;
    setEar(null);
    if (phase !== "done" || skipped.current) game.current?.sound.hush(); // the last words of an ending may be finished on the page after it
  }, [phase]);

  const go = useCallback((wait?: number) => {
    setSaid(null);
    setCaught(null);
    setPhase("play");
    game.current?.play();
    if (heard.current < openedRef.current) void radio(openedRef.current, wait);
  }, [setPhase, radio]);

  const goRef = useRef(go);
  goRef.current = go;

  /** The button in the menu. The very first time, one sees the lights go out: saved before it starts, so that a reload doesn't show it again. */
  const enter = async () => {
    const g = game.current;
    if (!g || !films.current || begun.current || openedRef.current > 0 || roomRef.current > 0) return go();
    begun.current = true;
    save(mainRef.current, 0);
    g.ready();
    setPhase("hack");
    await films.current.lightsOut(g);
    if (game.current && phaseRef.current === "hack") go();
  };

  /** Away from a camera: the arm goes down, and the tape plays on. */
  const leaveCamera = async () => {
    const g = game.current;
    if (!g || !films.current || !hacking) return;
    setPhase("hack");
    await films.current.lowerArm(g, films.current.linkTo(g, { cam: hacking.cam }), g.cams[hacking.cam].off);
    if (phaseRef.current === "hack") go();
  };

  /** Away from a lock: the arm goes down first, if it was up. */
  const leave = async (n: number) => {
    const g = game.current;
    if (g && films.current && g.wrist.root.visible) {
      setPhase("hack");
      await films.current.lowerArm(g, films.current.linkTo(g, { door: n }), openedRef.current >= n);
      if (phaseRef.current !== "hack") return;
    }
    if (n === 1 && level.printer && fresh.current) {
      fresh.current = false;
      void printed();
    } else await look();
  };

  /** Look what your code did: only right after a lock was opened. Everything is saved already. */
  const look = async () => {
    const g = game.current;
    const n = news.current;
    news.current = 0;
    if (!g || !films.current || !n) return go();
    setSaid(null);
    setPhase("hack");
    await films.current.reveal(g, n);
    if (game.current && phaseRef.current === "hack") go(films.current.quiet(g, n) || undefined);
  };

  /** Somebody speaks: the recorded voice, and the words on the page. */
  const say = useCallback((who: string, clip: Voice) => {
    const name = cardRef.current?.name;
    setSaid({ who, text: p.voice[clip].replace("{name}", name ? ` ${name}` : "") });
    return game.current?.sound.say(lang, clip) ?? Promise.resolve();
  }, [lang, p]);

  // The boards on the big screen always show where the mission stands.
  const names = useMemo(() => partsOf(blank).map((x) => x.title.replace(/^.* \+ /, "")), [blank]);
  const board = useCallback((rows: (i: number) => BoardRow, big: BoardBig) => {
    game.current?.onScreen((ctx) => drawBoard(ctx, level.rocket ? "LAUNCH CONTROL" : "VAULT SECURITY", level.signs.done,
      level.terminals.map((x, i) => ({ name: `${x.lock}  ${names[i] ?? ""}`, ...rows(i) })), big));
  }, [level, names]);
  useEffect(() => {
    if (!loaded) return;
    board((i) => (i < opened ? { state: "ok", note: "" } : { state: "wait", note: "" }),
      level.rocket ? { label: "COUNTDOWN", text: opened >= total ? "READY" : "HOLD", color: opened >= total ? "#3ddc8f" : "#f2b33d" }
        : { label: "VAULT DOOR", text: opened >= total ? "OPEN" : "LOCKED", color: opened >= total ? "#3ddc8f" : "#ff6464" });
  }, [loaded, opened, board, level, total]);

  /** The agent's card. Someone who comes back with lock 1 open but no saved card gets it made from their main.py. */
  const makeCard = useCallback((f: Facts) => {
    cardRef.current = cardFrom(f);
    game.current?.setCard(drawCard(cardRef.current, agentId));
    save(mainRef.current, openedRef.current);
  }, [agentId, save]);

  useEffect(() => {
    if (loaded && boot === "ready" && level.printer && opened > 0 && !cardRef.current) python.current?.ending(mainRef.current).then((r) => makeCard(r.facts)).catch(() => {});
  }, [loaded, boot, opened, level, makeCard]);

  const showCard = useCallback(async () => {
    const g = game.current;
    if (!g || !films.current || !cardRef.current) return;
    g.pause();
    setHeld(true);
    setPhase("card");
    await films.current.readCard(g);
    if (phaseRef.current === "card") go();
  }, [go, setPhase]);

  const heldRef = useRef(false);
  heldRef.current = held;
  const putAway = useCallback(() => {
    if (!heldRef.current) return; // still being printed
    if (game.current) game.current.taken = true;
    setHeld(false);
  }, []);

  /** Lock 1 has just opened: out of the terminal, over to the printer. */
  const printed = async () => {
    const g = game.current;
    if (!g || !films.current || !cardRef.current) return look();
    setHeld(false);
    setPhase("card");
    cue.current = (name) => {
      if (name === "print") void say(p.voice.hq, "card");
      if (name === "hold") setHeld(true);
    };
    await films.current.printCard(g);
    if (phaseRef.current === "card") await look();
  };

  // In training a catch is a lesson: show the card, hear the warning. Kept in a ref, because the engine holds on to its listener.
  const onCaught = useRef<(by: "guard" | "camera") => void>(() => {});
  const times = useRef(0);
  onCaught.current = (by) => {
    setCaught({ by, feed: false });
    setPhase("caught");
    const g = game.current!;
    if (!level.training || !films.current) return;
    if (!cardRef.current) g.setCard(drawCard(cardFrom({}), agentId));
    const which = times.current++ % 2 ? 2 : 1;
    const clip = `${by}${which}` as Voice;
    cue.current = (name) => {
      if (name === "feed") setCaught({ by, feed: true });
      if (name === "speak") void say(p.training[by], clip);
    };
    void (by === "guard" ? films.current.askedByGuard(g, which) : films.current.askedByCamera(g));
  };
  const backToDoor = () => {
    game.current?.sound.hush();
    game.current?.toCheckpoint();
    go();
  };

  useEffect(() => {
    // Without a captured mouse there is no "mouse let go" to pause on, so Esc and P are heard here too.
    const key = (e: KeyboardEvent) => {
      if (phaseRef.current === "play" && (e.code === "Escape" || e.code === "KeyP")) {
        game.current?.pause();
        setPhase("paused");
      } else if (phaseRef.current === "play" && e.code === "KeyR" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        void radio(openedRef.current);
      } else if (e.code === "KeyI" && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (phaseRef.current === "play") void showCard();
        else if (phaseRef.current === "card") putAway();
      } else if (phaseRef.current === "card" && (e.code === "KeyE" || e.code === "Escape")) putAway();
      else if (phaseRef.current === "finale" && /^Digit[123]$/.test(e.code) && game.current) {
        const cam = ["pad", "tower", "rocket"][Number(e.code.slice(5)) - 1];
        game.current.cam = game.current.cam === cam ? "" : cam;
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
  }, [setPhase, showCard, putAway, radio]);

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

  const [, setEdits] = useState(0);
  const tryCamera = async (code: string) => {
    try {
      return await python.current!.program(code);
    } catch (e) {
      python.current?.restart();
      if (python.current) watchBoot(python.current);
      throw e;
    }
  };

  const solved = (facts: Facts) => {
    const n = openedRef.current + 1;
    if (lock !== n) return;
    if (n === 1 && level.printer) {
      makeCard(facts);
      fresh.current = true;
    }
    save(mainRef.current, n);
    game.current?.sound.good();
    news.current = n;
    game.current?.solve(n, true);
  };

  /** The ending. main.py runs for real; the building, the boards and the cameras show what came out of it. */
  async function finale(c: string) {
    const g = game.current!;
    const scenes = films.current!;
    setCode(c);
    setSaid(null);
    setPhase("finale");
    skipped.current = false;
    g.cam = "";
    let result: Ending;
    try {
      result = await python.current!.ending(mainRef.current);
    } catch (e) {
      console.error("[game] ending", e);
      python.current?.restart();
      if (python.current) watchBoot(python.current);
      result = { facts: {}, picture: [], poll: [] };
    }
    if (!game.current) return; // left the page
    setEnding(result);
    if (level.rocket) await liftOff(g, scenes, result);
    else {
      if (level.printer) makeCard(result.facts);
      cue.current = (name, n) => {
        if (name === "shot") setShot(n!);
        if (name === "vault") setShot(7);
        if (name === "sign") {
          setShot(-1); // nothing else on the page while HQ speaks
          void say(p.voice.hq, "vault").then(() => (g.heard = true));
        }
      };
      const film = scenes.breakIn(g, result.picture, cardRef.current ?? cardFrom(result.facts), agentId);
      if (skipped.current) g.cut(); // pressed while main.py was still running
      await film;
      setShot(8);
    }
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

  /** The poll, the countdown, the flight. Resolves in orbit. */
  async function liftOff(g: Game, scenes: Films, { facts, poll }: Ending) {
    const count = Math.max(3, Math.min(20, Number(facts.countdown_start) || 10));
    const stages = Math.max(1, Math.min(6, Number(facts.full_stages) || 3));
    const wait = async (ms: number) => {
      for (let i = 0; i < ms && !skipped.current && game.current; i += 50) await sleep(50);
    };
    g.bare = true; // still dark, but in real colour: only the big screen glows
    g.watch(true);
    const rows = (done: number) => (i: number): BoardRow => ({ state: i < done ? "ok" : i === done ? "now" : "wait", note: i < done ? (poll[i]?.note ?? "") : "" });
    const start = { label: "COUNTDOWN", text: `T-${count}`, color: "#f2b33d" };
    board(rows(0), start);
    await wait(1300);
    for (let i = 1; i <= total; i++) {
      board(rows(i), start);
      if (!skipped.current) g.sound.beep();
      await wait(620);
    }
    g.lights(true); // seven times GO: the base has its power back
    await wait(400);
    if (!skipped.current) void say(p.flight.title, "go");
    await wait(2600);
    for (let n = count; n > 3; n--) {
      board(rows(total), { label: "COUNTDOWN", text: `T-${n}`, color: "#3ddc8f" });
      if (!skipped.current) g.sound.beep();
      await wait(720);
    }
    await Promise.race([g.flightReady, sleep(20000)]); // on a slow PC the board waits a little longer, instead of the rocket standing still
    if (!game.current) return;
    g.watch(false);
    setSaid(null);
    let spoken = false;
    await new Promise<void>((done) => {
      cue.current = (name, n) => {
        const says = p.flight.events;
        if (name === "end") return done();
        setEvent(name === "stage" ? says.stage(n!) : (says[name as "ignition"] ?? ""));
        if (skipped.current && name !== "orbit" && name !== "wings") return;
        if (name === "ignition") void say(p.flight.title, "liftoff");
        if (name === "stage") void say(p.flight.title, "stage");
        if (name === "orbit") void say(p.flight.title, "orbit").then(() => (spoken = true));
        if (name === "wings") void (async () => {
          for (let i = 0; i < 40 && !spoken; i++) await sleep(100); // one at a time
          if (game.current && phaseRef.current === "finale") void say(p.flight.title, "wings");
        })();
      };
      void scenes.fly(g, stages, (facts.rocket_name ?? "").trim().slice(0, 9));
      if (skipped.current) g.skipTo(3 + scenes.FLIGHT_SKIP);
    });
  }

  const skip = () => {
    const g = game.current;
    if (!g) return;
    skipped.current = true;
    g.sound.hush();
    g.sound.quiet();
    setSaid(null);
    if (level.rocket) g.skipTo(3 + films.current!.FLIGHT_SKIP + ((g.peek().film ?? 0) >= 3 + films.current!.FLIGHT_SKIP ? films.current!.ORBIT_SKIP : 0)); // once: to orbit, twice: to the flight log
    else g.cut();
  };

  const startOver = () => {
    roomRef.current = 0;
    cardRef.current = null;
    begun.current = false;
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

  const graphics = (q: Quality) => {
    setQuality(q);
    game.current?.setQuality(q);
    try {
      localStorage.setItem(QUALITY_KEY, q);
    } catch {
      // private window
    }
  };

  const guarding = (d: Difficulty) => {
    setDifficulty(d);
    if (game.current) game.current.difficulty = d;
    try {
      localStorage.setItem(LEVEL_KEY, d);
    } catch {
      // private window
    }
  };

  const mood = alarm > 0.6 ? "spotted" : alarm > 0.05 ? "noticed" : "hidden";
  const doors = new Set(level.terminals.map((x) => x.lock).filter((n) => n <= opened));
  const menu = phase === "brief" || phase === "paused";

  return (
    <div className="game">
      <canvas ref={canvas} aria-label={words.canvasLabel} />

      {goggles && phase !== "brief" && phase !== "paused" && phase !== "terminal" && phase !== "camera" && <div className="game-tube" aria-hidden />}
      {phase === "play" && (
        <div className="game-hud">
          <div className="game-goal">
            <small>{words.locks(opened, total)}</small>
            <b>{words.goals[opened]}</b>
            {difficulty !== "hard" && <span className="game-way">
              <span ref={arrow} className="game-arrow" aria-hidden>▲</span>
              {metres !== null && p.metres(metres)}
            </span>}
          </div>
          <div className={`game-mood ${mood}`} role="status">
            <span className="game-meter"><span style={{ width: `${Math.round(alarm * 100)}%` }} /></span>
            {p[mood]}
            {crouch && <em>{p.crouching}</em>}
          </div>
          <span className="game-dot" aria-hidden />
          {can ? <div className="game-use"><kbd>E</kbd> {can === "guard" ? p.sleepIt : p.hackCam}</div>
            : near !== null && busy ? <div className="game-use busy">{p.busy[busy]}</div>
            : near !== null && <div className="game-use"><kbd>E</kbd> {level.terminals.some((x) => x.lock === near && x.wrist) ? p.hackIt : p.useIt}</div>}
        </div>
      )}
      {ear && (phase === "play" || phase === "hack") && <div className="game-hud"><div className="game-radio" role="status"><b>{ear.who}</b> <bdi>{ear.text}</bdi></div></div>}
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
                    {([["W A S D", p.keys.move], [p.mouse, p.keys.look], ["← →", p.keys.turn], ["E", p.keys.use], ["C", p.keys.crouch], ["N", p.keys.night], ["Shift", p.keys.run], ["R", p.keys.again], ...(level.printer ? [["I", p.card.show] as const] : []), ["Esc", p.keys.pause]] as const).map(([k, v]) => (
                      <div key={k}><dt><kbd>{k}</kbd></dt><dd>{v}</dd></div>
                    ))}
                  </dl>
                </div>
              </>
            )}
            {!broken && !touch && (
              <div className="game-quality" role="group" aria-label={p.level.title}>
                <span className="muted small">{p.level.title}</span>
                {(["easy", "normal", "hard"] as const).map((d) => (
                  <button key={d} type="button" aria-pressed={difficulty === d} onClick={() => guarding(d)}>{p.level[d]}</button>
                ))}
                <small className="muted">{p.level.about[difficulty]} {p.level.same}</small>
              </div>
            )}
            <div className="actions">
              {!broken && !touch && (
                <button type="button" className="btn btn-primary" onClick={() => void enter()} disabled={!loaded} autoFocus>
                  {phase === "paused" || opened > 0 ? p.resume : words.start}
                </button>
              )}
              {!broken && !touch && <button type="button" className="btn" onClick={toggleSound}>{sound ? p.soundOn : p.soundOff}</button>}
              {(broken || touch) && <a className="btn" href={`/guide/${slug}`}>{t.dash.guide}</a>}
              <a className="btn" href="/dashboard">{p.leave}</a>
            </div>
            {!broken && !touch && (
              <div className="game-quality" role="group" aria-label={p.quality.title}>
                <span className="muted small">{p.quality.title}</span>
                {(["low", "medium", "high"] as const).map((q) => (
                  <button key={q} type="button" aria-pressed={quality === q} disabled={!loaded} onClick={() => graphics(q)}>{p.quality[q]}</button>
                ))}
              </div>
            )}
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

      {phase === "caught" && !level.training && (
        <div className="game-menu caught">
          <div className="game-card small-card" role="alertdialog" aria-label={p.caughtTitle}>
            <h1>{p.caughtTitle}</h1>
            <p>{words.caughtText}</p>
            <button type="button" className="btn btn-primary" autoFocus onClick={backToDoor}>{p.caughtGo}</button>
          </div>
        </div>
      )}

      {phase === "caught" && level.training && (
        <>
          <div className="game-flag"><b>{p.training.badge}</b> {caught && p.training[caught.by]}</div>
          {caught?.feed && <div className="game-feed" aria-hidden><i /><i /><i /><i /></div>}
          <button type="button" className="btn btn-primary game-back" autoFocus onClick={backToDoor}>{p.training.back}</button>
        </>
      )}

      {phase === "card" && held && (
        <div className="game-held">
          <p><Rich text={p.card.hint} /></p>
          <button type="button" className="btn btn-primary" autoFocus onClick={putAway}>{said ? p.card.take : p.card.close}</button>
        </div>
      )}

      {said && (phase === "card" || phase === "caught" || phase === "finale" || phase === "done") && (
        <div className={`game-said ${phase}${level.rocket ? " rocket" : ""}`} role="status"><b>{said.who}</b> <bdi>{said.text}</bdi></div>
      )}

      {phase === "camera" && hacking && (
        <CameraHack
          {...hacking}
          code={programs.current.get(hacking.cam)!.code}
          starting={boot === "wait"}
          run={tryCamera}
          onCode={(code) => {
            programs.current.get(hacking.cam)!.code = code;
            setEdits((n) => n + 1);
          }}
          onLooped={() => {
            game.current?.loop(hacking.cam);
            game.current?.sound.tape();
          }}
          onClose={() => void leaveCamera()}
        />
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
          wrist={level.terminals.some((x) => x.lock === lock && x.wrist)}
          onClose={() => void leave(lock)}
        />
      )}

      {phase === "finale" && (
        <>
          {level.rocket ? flight && <FlightDeck facts={ending?.facts ?? {}} flight={flight} event={event} /> : ending && shot >= 0 && <Replay facts={ending.facts} shot={shot} card={cardRef.current} agentId={agentId} />}
          <button type="button" className="btn btn-small game-skip" onClick={skip}>{p.skip}</button>
        </>
      )}
      {phase === "done" && ending && (level.rocket ? <FlightLog facts={ending.facts} /> : <Replay facts={ending.facts} shot={8} card={cardRef.current} agentId={agentId} />)}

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
