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
type Tab = "hints" | "tools" | "guide";

/** Which terminal a test belongs to. A step 0 is done at the first one. */
const lockOf = (test: string) => {
  const n = test.match(/^test_(?:lock|station|step)(\d+)_/)?.[1];
  return n === undefined ? 0 : Math.max(1, Number(n));
};
const CRASH = "test_00";

export function Terminal({ slug, lock, main, blank, solved, starting, guide, guideLang, check, onMain, onSolved, onRunFinal, onClose }: {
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
}) {
  const { t } = useI18n();
  const p = t.play;
  const words = p.levels[slug as keyof typeof p.levels];
  const box = useRef<HTMLDivElement>(null);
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
  const [tab, setTab] = useState<Tab>("hints");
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

  const crash = result?.tests.find((x) => x.name.startsWith(CRASH) && x.outcome !== "passed");
  const mine = (result?.tests ?? []).filter((x) => (lock ? lockOf(x.name) === lock : lockOf(x.name) > 0));
  const bad = mine.filter((x) => x.outcome !== "passed");
  const title = lock ? `${words.lock(lock)}: ${issued?.title ?? ""}` : words.console;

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
          <CodeEditor
            key={view.n}
            text={view.text}
            firstLine={view.line}
            label={p.editorLabel}
            onChange={edit}
            onRun={run}
          />
          <div className="game-code-bar">
            <button type="button" className="btn btn-primary" onClick={run} disabled={busy}>
              {busy ? (starting ? p.startingShort : p.running) : lock ? p.run : <Rich text={p.finalRun} />}
            </button>
            <kbd dir="ltr">Ctrl + Enter</kbd>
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
          </div>
        </section>
        <section className="game-side">
          <div className="game-tabs" role="tablist">
            {([["hints", p.tabHints], ["tools", p.tabTools], ["guide", p.tabGuide]] as const).map(([key, name]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}>{name}</button>
            ))}
          </div>
          <div className="game-side-body" aria-live="polite">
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
                {!result && !problem && !open && <p className="muted"><Rich text={lock ? p.firstHint : words.final} /></p>}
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
          </div>
        </section>
      </div>
    </div>
  );
}
