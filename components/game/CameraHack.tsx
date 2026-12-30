"use client";

// A security camera on the agent's arm screen: what the guards see, and the small program behind it (lib/game/camera.ts).
// Once the program plays a tape of the empty room, the guards see nothing else any more.

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { Rich } from "@/components/Markdown.tsx";
import { useI18n } from "@/components/LangProvider.tsx";
import type { Program, Trouble } from "@/lib/game/camera.ts";
import type { Ran } from "@/lib/game/python.ts";

const CodeEditor = dynamic(() => import("./CodeEditor.tsx"), { ssr: false });

export function CameraHack({ cam, program, code, live, tape, starting, run, onCode, onLooped, onClose }: {
  cam: number;
  program: Program;
  code: string; // the program as the student left it
  live: string; // two pictures: the room with the agent in it, and empty
  tape: string;
  starting: boolean; // Python isn't up yet
  run: (code: string) => Promise<Ran>;
  onCode: (code: string) => void;
  onLooped: () => void;
  onClose: () => void;
}) {
  const p = useI18n().t.play;
  const c = p.camera;
  const [first] = useState(code);
  const [n, setN] = useState(0);
  const [start, setStart] = useState(first);
  const [busy, setBusy] = useState(false);
  const [looped, setLooped] = useState(false);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const [error, setError] = useState("");

  async function go() {
    if (busy || looped) return;
    setBusy(true);
    setTrouble(null);
    setError("");
    try {
      const r = await run(code);
      const wrong = r.stopped || r.error ? null : program.check(r.values, code);
      if (r.stopped) setError(p.stopped);
      else if (r.error) setError(r.error);
      else if (wrong) setTrouble(wrong);
      else {
        setLooped(true);
        onLooped();
      }
    } catch {
      setError(p.pythonError);
    }
    setBusy(false);
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented && !(e.target as HTMLElement).closest?.(".cm-editor")) onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  return (
    <div className="game-wrist" role="dialog" aria-modal="true" aria-label={c.name(cam + 1)}>
      <i className="wrist-strap" aria-hidden="true" />
      <div className="wrist-case">
        <div className={looped ? "wrist-screen open" : "wrist-screen"}>
          <header>
            <div><b>{c.name(cam + 1)}</b><span dir="ltr" lang="en">camera.py</span></div>
            <button type="button" className="btn btn-small" onClick={onClose}>{p.close}</button>
          </header>
          <figure className={looped ? "cam-feed tape" : "cam-feed"}>
            {(looped ? tape : live) && <img src={looped ? tape : live} alt={looped ? c.tapeAlt : c.liveAlt} />}
            <figcaption><b>{looped ? c.tape : c.live}</b> <span>{c.seen}</span></figcaption>
          </figure>
          <div className="wrist-pages">
            <div className="wrist-page">
              <CodeEditor key={n} text={start} firstLine={1} label={c.editor} wrap onChange={onCode} onRun={go} />
            </div>
          </div>
          <div className="cam-says" aria-live="polite">
            {looped ? <p className="game-pass">{c.done}</p>
              : busy ? <p className="muted">{starting ? p.booting : p.running}</p>
              : trouble ? <p className="game-fail"><Rich text={c.hints[trouble]} /></p>
              : error ? <p className="game-fail"><bdi dir="auto">{error}</bdi></p>
              : <p className="muted">{c.task}</p>}
          </div>
          <div className="game-code-bar">
            {looped
              ? <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>{p.goOn}</button>
              : <button type="button" className="btn btn-primary" onClick={go} disabled={busy}>{busy ? p.running : c.run}</button>}
            {!looped && <kbd dir="ltr">Ctrl + Enter</kbd>}
            {!looped && <span className="game-code-links">
              <button type="button" className="linklike" onClick={() => { onCode(program.code); setStart(program.code); setN(n + 1); setTrouble(null); setError(""); }}>{p.reset}</button>
            </span>}
          </div>
        </div>
      </div>
    </div>
  );
}
