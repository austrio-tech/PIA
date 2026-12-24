"use client";

// The code editor on a terminal in the game: Python colours, undo, indenting. It holds one piece of main.py at a time.

import { useEffect, useRef } from "react";
import { basicSetup } from "codemirror";
import { EditorState, Prec } from "@codemirror/state";
import { EditorView, keymap, lineNumbers } from "@codemirror/view";
import { indentWithTab } from "@codemirror/commands";
import { python } from "@codemirror/lang-python";
import { oneDark } from "@codemirror/theme-one-dark";

export default function CodeEditor({ text, firstLine, label, onChange, onRun }: {
  text: string; // what to start with; give the component a new key to load something else
  firstLine: number;
  label: string;
  onChange: (text: string) => void;
  onRun: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef({ onChange, onRun });
  latest.current = { onChange, onRun };

  useEffect(() => {
    const view = new EditorView({
      parent: box.current!,
      state: EditorState.create({
        doc: text,
        extensions: [
          Prec.highest(keymap.of([{ key: "Mod-Enter", run: () => (latest.current.onRun(), true) }])),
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
    view.focus();
    return () => view.destroy();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="game-editor" dir="ltr" lang="en" />;
}
