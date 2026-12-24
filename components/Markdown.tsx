// A small, safe markdown renderer for the Handler's replies: paragraphs, lists,
// quotes, headings, code blocks, `code`, **bold** and *italic*. It builds React
// elements only (no raw HTML), and leaves links as plain text.

import type { ReactNode } from "react";

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`\n]+`|\*\*(?:[^*`\n]|`[^`\n]+`)+\*\*|\*[^*\s][^*\n]*\*)/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = `${key}-${i++}`;
    if (tok.startsWith("`")) out.push(<code key={k} dir="ltr">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("**")) out.push(<strong key={k}>{inline(tok.slice(2, -2), k)}</strong>);
    else out.push(<em key={k}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

const withBreaks = (lines: string[], key: string) =>
  lines.flatMap((l, i) => (i ? [<br key={`${key}-br${i}`} />, ...inline(l, `${key}-${i}`)] : inline(l, `${key}-${i}`)));

/** One line of text with `code`, **bold** and *italic*. */
export const Rich = ({ text }: { text: string }) => <>{inline(text, "r")}</>;

/** `dir`: the text's direction. By default each block goes by its own first letters (a chat can mix languages). */
export function Markdown({ text, dir = "auto" }: { text: string; dir?: "auto" | "ltr" | "rtl" }) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let n = 0;
  while (i < lines.length) {
    const line = lines[i];
    const key = `b${n++}`;
    if (/^\s*```/.test(line)) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++; // closing fence
      blocks.push(<pre key={key} dir="ltr"><code>{code.join("\n")}</code></pre>);
      continue;
    }
    if (!line.trim()) {
      i++;
      continue;
    }
    const h = line.match(/^\s*#{1,6}\s+(.*)$/);
    if (h) {
      blocks.push(<p key={key} dir={dir} className="md-h"><strong>{inline(h[1], key)}</strong></p>);
      i++;
      continue;
    }
    if (/^\s*[-*•]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]\s+/.test(line);
      const item = ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*•]\s+(.*)$/;
      const items: string[] = [];
      while (i < lines.length && item.test(lines[i])) items.push(lines[i++].match(item)![1]);
      const lis = items.map((t, j) => <li key={j}>{inline(t, `${key}-${j}`)}</li>);
      blocks.push(ordered ? <ol key={key} dir={dir}>{lis}</ol> : <ul key={key} dir={dir}>{lis}</ul>);
      continue;
    }
    if (/^\s*>/.test(line)) {
      const quote: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) quote.push(lines[i++].replace(/^\s*>\s?/, ""));
      blocks.push(<blockquote key={key} dir={dir}>{withBreaks(quote, key)}</blockquote>);
      continue;
    }
    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*(```|#{1,6}\s|[-*•]\s|\d+[.)]\s|>)/.test(lines[i])
    ) {
      para.push(lines[i++]);
    }
    if (!para.length) para.push(lines[i++]); // never stall on an odd line
    blocks.push(<p key={key} dir={dir}>{withBreaks(para, key)}</p>);
  }
  return <div className="md">{blocks}</div>;
}
