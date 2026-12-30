"use client";

// The code editor on a terminal in the game: Python colours, undo, indenting. It holds one piece of main.py at a time.

import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorState, Prec } from "@codemirror/state";
import { Decoration, EditorView, keymap, lineNumbers, MatchDecorator, ViewPlugin, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";

// Where long lines are broken, the drawn lines around a header ("# -----") are cut off at the edge instead.
const rules = new MatchDecorator({ regexp: /^# [-=]{8,}[ \t]*$/gm, decorate: (add, from) => add(from, from, Decoration.line({ class: "cm-rule" })) });
const cutRules = ViewPlugin.fromClass(class {
  marks: DecorationSet;
  constructor(view: EditorView) {
    this.marks = rules.createDeco(view);
  }
  update(u: ViewUpdate) {
    this.marks = rules.updateDeco(u, this.marks);
  }
}, { decorations: (x) => x.marks });

export default function CodeEditor({ text, firstLine, label, wrap = false, shown = true, onChange, onRun }: {
  text: string; // what to start with; give the component a new key to load something else
  firstLine: number;
  label: string;
  wrap?: boolean; // break long lines instead of scrolling sideways
  shown?: boolean; // false while another tab covers it; it takes the keyboard back when it is shown again
  onChange: (text: string) => void;
  onRun: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const latest = useRef({ onChange, onRun });
  latest.current = { onChange, onRun };

  useEffect(() => {
    // The key that opened the terminal may still be down, or its letter on the way: that isn't typing.
    const born = performance.now();
    let fresh = false;
    const view = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        doc: text,
        extensions: [
          Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (latest.current.onRun(), true) }])),
          Prec.highest(EditorView.domEventHandlers({
            keydown: (e) => {
              if (!e.repeat) fresh = true;
              else if (!fresh) e.preventDefault();
              return e.repeat && !fresh;
            },
            beforeinput: (e) => {
              if (fresh || e.inputType !== "insertText" || performance.now() - born > 600) return false;
              e.preventDefault();
              return true;
            },
          })),
          ...(wrap ? [EditorView.lineWrapping, cutRules] : []),
          lineNumbers({ formatNumber: (n) => String(n + firstLine - 1) }),
          basicSetup,
          keymap.of([indentWithTab]),
          python(),
          oneDark,
          EditorState.tabSize.of(4),
          EditorView.contentAttributes.of({ "aria-label": label, spellcheck: "false" }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) latest.current.onChange(u.state.doc.toString());
          }),
        ],
      }),
    });
    // Start at the first blank.
    const blank = text.search(/\.\.\.[ \t]*(#.*)?$/m);
    if (blank >= 0) view.dispatch({ selection: { anchor: blank, head: blank + 3 }, effects: EditorView.scrollIntoView(blank, { y: "center" }) });
    editor.current = view;
    view.focus();
    return () => view.destroy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const was = useRef(shown);
  useEffect(() => {
    if (shown && !was.current) editor.current?.focus();
    was.current = shown;
  }, [shown]);

  return <div ref={box} className="game-editor" dir="ltr" lang="en" />;
}
