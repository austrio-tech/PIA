"use client";

// A terminal in the game: one lock's part of main.py, the mission's own tests, and help.

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { Markdown, Rich } from "@/components/Markdown.tsx";
import { useI18n } from "@/components/LangProvider.tsx";
import { dirOf, type Lang } from "@/lib/i18n/index.ts";
import { partsOf, toolkitOf } from "@/lib/game/mainFile.ts";
import type { CheckResult, Facts } from "@/lib/game/python.ts";

const CodeEditor = dynamic(() => import("./CodeEditor.tsx"), { ssr: false });

export type GuidePart = { lock: number; title: string; body: string };
type Tab = "code" | "hints" | "tools" | "guide";

/** Which terminal a test belongs to. A step 0 is done at the first one. */
const lockOf = (test: string) => {
  const n = test.match(/^test_(?:lock|station|step)(\d+)_/)?.[1];
  return n === undefined ? 0 : Math.max(1, Number(n));
};
const CRASH = "test_00";

export function Terminal({ slug, lock, main, blank, solved, starting, guide, guideLang, check, onMain, onSolved, onRunFinal, onClose, wrist = false }: {
  slug: string;
  lock: number; // 0: the main console
  main: string;
  blank: string; // main.py as it was issued
  solved: boolean; // this lock was opened before
  starting: boolean; // Python isn't up yet
  guide: GuidePart[];
  guideLang: Lang;
  check: (main: string) => Promise<CheckResult>;
  onMain: (main: string) => void;
  onSolved: (facts: Facts) => void;
  onRunFinal: (code: string) => void;
  onClose: () => void;
  wrist?: boolean; // on the screen strapped to the agent's arm, at a door, instead of on a desk
}) {
  const { t } = useI18n();
  const p = t.play;
  const words = p.levels[slug as keyof typeof p.levels];
  const box = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLDivElement>(null);
  // What the editor holds: this lock's piece of the file with everything before and after it kept aside, or the whole file.
  // Cut once, when it opens: whatever the student does to this piece, even to its header, the rest can't be touched.
  const cut = (text: string, all: boolean) => {
    const at = all ? undefined : partsOf(text).find((x) => x.lock === lock);
    return at
      ? { all: false, before: text.slice(0, at.start), text: text.slice(at.start, at.end).trimEnd() + "\n\n", after: "\n" + text.slice(at.end), line: at.firstLine }
      : { all: true, before: "", text, after: "", line: 1 };
  };
  const [view, setView] = useState(() => ({ ...cut(main, false), n: 0 }));
  const [sure, setSure] = useState(false);
  const issued = partsOf(blank).find((x) => x.lock === lock);
  const [tab, setTab] = useState<Tab>(wrist && !solved ? "code" : "hints");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);
  const [problem, setProblem] = useState(false);
  const [open, setOpen] = useState(solved);
  const tools = useMemo(() => toolkitOf(blank), [blank]);
  const help = guide.filter((g) => (lock ? g.lock === lock : true));
  const latest = useRef(main);
  latest.current = main;

  const edit = (text: string) => onMain(view.all ? text : view.before + text.trimEnd() + "\n\n" + view.after);
  const show = (text: string, all: boolean) => {
    setSure(false);
    setView({ ...cut(text, all), n: view.n + 1 });
  };
  const reset = () => {
    const fresh = view.all || !issued ? blank : view.before + blank.slice(issued.start, issued.end).trimEnd() + "\n\n" + view.after;
    onMain(fresh);
    setResult(null);
    show(fresh, view.all);
  };

  async function run() {
    if (busy) return;
    setBusy(true);
    setTab("hints");
    setProblem(false);
    try {
      const r = await check(latest.current);
      setResult(r);
      const mine = r.tests.filter((x) => x.name.startsWith(CRASH) || lockOf(x.name) === lock);
      if (lock && !r.stopped && mine.length > 1 && mine.every((x) => x.outcome === "passed")) {
        if (!open) onSolved(r.facts);
        setOpen(true);
      } else if (!lock && r.code) onRunFinal(r.code);
    } catch {
      setResult(null);
      setProblem(true);
    }
    setBusy(false);
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Esc closes the terminal, but not while it is closing the editor's own little windows.
      if (e.key === "Escape" && !e.defaultPrevented && !(e.target as HTMLElement).closest?.(".cm-editor")) onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  // The editor has just been covered: the keyboard goes to what covers it.
  useEffect(() => {
    if (wrist && busy) side.current?.focus();
  }, [wrist, busy]);

  // On the wrist the results cover the editor, so Ctrl+Enter has to work from there too.
  const again = useRef(run);
  again.current = run;
  useEffect(() => {
    if (!wrist) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.repeat || (e.target as HTMLElement).closest?.(".cm-editor")) return;
      e.preventDefault();
      void again.current();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [wrist]);

  const crash = result?.tests.find((x) => x.name.startsWith(CRASH) && x.outcome !== "passed");
  const mine = (result?.tests ?? []).filter((x) => (lock ? lockOf(x.name) === lock : lockOf(x.name) > 0));
  const bad = mine.filter((x) => x.outcome !== "passed");
  const title = lock ? `${words.lock(lock)}: ${issued?.title ?? ""}` : words.console;

  const editor = (
    <CodeEditor
      key={view.n}
      text={view.text}
      firstLine={view.line}
      label={p.editorLabel}
      onChange={edit}
      onRun={run}
      wrap={wrist}
      shown={!wrist || tab === "code"}
    />
  );
  const runButton = (
    <button type="button" className="btn btn-primary" onClick={run} disabled={busy}>
      {busy ? (starting ? p.startingShort : p.running) : lock ? p.run : <Rich text={p.finalRun} />}
    </button>
  );
  const links = (
    <span className="game-code-links">
      <button type="button" className="linklike" onClick={() => (sure ? reset() : setSure(true))} onBlur={() => setSure(false)}>
        {sure ? p.resetSure : p.reset}
      </button>
      {lock > 0 && (
        <button type="button" className="linklike" onClick={() => show(main, !view.all)}>
          <Rich text={view.all ? words.onlyLock(lock) : p.wholeFile} />
        </button>
      )}
    </span>
  );
  const tabs = (keys: readonly (readonly [Tab, string])[]) => (
    <div className="game-tabs" role="tablist">
      {keys.map(([key, name]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{name}</button>
      ))}
    </div>
  );
  const pages = [["hints", p.tabHints], ["tools", p.tabTools], ["guide", p.tabGuide]] as const;
  const page = (
    <>
      {tab === "tools" && <pre dir="ltr" lang="en">{tools}</pre>}
      {tab === "guide" && (
        <>
          <p className="muted small">{p.guideWarn}</p>
          {help.map((g) => (
            <details key={g.title} className="guide-part">
              <summary><span className="guide-part-title" dir={dirOf(guideLang)}>{g.title}</span> <span className="guide-part-hint">{p.guideShow}</span></summary>
              <div className="guide-part-body" lang={guideLang} dir={dirOf(guideLang)}><Markdown text={g.body} dir={dirOf(guideLang)} /></div>
            </details>
          ))}
        </>
      )}
      {tab === "hints" && (
        <>
          {open && lock > 0 && (
            <div className="game-open">
              <p><b>{words.opened[lock - 1]}</b></p>
              <button type="button" className="btn btn-primary" onClick={onClose} autoFocus>{p.goOn}</button>
            </div>
          )}
          {busy && starting && <p className="muted" role="status">{p.booting}</p>}
          {problem && <p className="notice error">{p.pythonError}</p>}
          {!result && !problem && !open && !(wrist && busy) && <p className="muted"><Rich text={lock ? p.firstHint : words.final} /></p>}
          {result?.stopped && <p className="notice error">{p.stopped}</p>}
          {crash && (
            <>
              <p className="notice error"><Rich text={p.skippedCrash} /></p>
              <pre className="game-hint" dir="ltr" lang="en">{crash.message}</pre>
            </>
          )}
          {result && !result.stopped && !crash && (
            <>
              {bad.length === 0 ? (
                <p className="game-pass">{p.passed(mine.length)}</p>
              ) : (
                <p className="game-fail">{lock ? p.failed(bad.length) : words.finalFix}</p>
              )}
              {bad.slice(0, 5).map((x) => (
                <div key={x.name}>
                  <div className="game-test" dir="ltr">{x.name}</div>
                  <pre className="game-hint" dir="ltr" lang="en">{x.message}</pre>
                </div>
              ))}
            </>
          )}
          {result?.printed.trim() && (
            <>
              <p className="muted small">{p.printed}</p>
              <pre className="game-printed" dir="ltr" lang="en">{result.printed}</pre>
            </>
          )}
        </>
      )}
    </>
  );

  if (wrist) {
    return (
      <div className="game-wrist" role="dialog" aria-modal="true" aria-label={`${p.wrist.title}: ${title}`} ref={box}>
        <i className="wrist-strap" aria-hidden="true" />
        <div className="wrist-case">
          <div className={open ? "wrist-screen open" : "wrist-screen"}>
            <header>
              <svg className="wrist-link" viewBox="0 0 24 24" role="img" aria-label={p.wrist.link}>
                <path d="M10 14a4.5 4.5 0 0 0 6.6.4l3-3a4.6 4.6 0 0 0-6.5-6.5L11.6 6.4" />
                <path d="M14 10a4.5 4.5 0 0 0-6.6-.4l-3 3a4.6 4.6 0 0 0 6.5 6.5l1.5-1.5" />
              </svg>
              <div>
                <b>{lock ? p.wrist.door(lock) : words.console}</b>
                {issued && <span dir="ltr" lang="en">{issued.title}</span>}
              </div>
              <button type="button" className="btn btn-small" onClick={onClose}>{p.close}</button>
            </header>
            {tabs([["code", p.wrist.code], ...pages])}
            <div className="wrist-pages">
              <div className={tab === "code" ? "wrist-page" : "wrist-page off"} role="tabpanel" aria-label={p.wrist.code}>{editor}</div>
              <div className={tab === "code" ? "wrist-page game-side-body off" : "wrist-page game-side-body"} role="tabpanel" aria-label={pages.find(([key]) => key === tab)?.[1]} aria-live="polite" tabIndex={-1} ref={side}>
                {tab === "hints" && busy && !starting && <p className="muted" role="status">{p.running}</p>}
                {page}
              </div>
            </div>
            <div className="game-code-bar">
              {runButton}
              <kbd dir="ltr">Ctrl + Enter</kbd>
              {tab === "code" ? links : <button type="button" className="btn wrist-back" onClick={() => setTab("code")}>{p.wrist.code}</button>}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="game-term" role="dialog" aria-modal="true" aria-label={title} ref={box}>
      <header>
        <div>
          <b>{lock ? words.lock(lock) : words.console}</b>
          {issued && <span dir="ltr" lang="en">{issued.title}</span>}
        </div>
        <button type="button" className="btn btn-small" onClick={onClose}>{p.close}</button>
      </header>
      <div className="game-term-body">
        <section className="game-code">
          {editor}
          <div className="game-code-bar">
            {runButton}
            <kbd dir="ltr">Ctrl + Enter</kbd>
            {links}
          </div>
        </section>
        <section className="game-side">
          {tabs(pages)}
          <div className="game-side-body" aria-live="polite">
            {page}
          </div>
        </section>
      </div>
    </div>
  );
}
