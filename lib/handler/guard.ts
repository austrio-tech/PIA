// Safety net for the Handler's replies: the prompt tells the model never to
// fill in a blank, and this catches the times it does anyway. Any line that
// assigns a value to one of the mission's blanks (vault_code = ..., in code or
// in prose) is turned back into a blank, unless the student wrote that exact
// line in their own message. A function the student has to write (its body is
// ... in main.py) gets the same treatment: a finished body goes back to "...".

import { en } from "../i18n/en.ts";
import { blockEnd, bodyCode, readDef } from "./mission.ts";

const PLACEHOLDER = /^(?:|\.\.\.|…|_+|\?+|<[^>]*>|Ellipsis)$/;

const squash = (s: string) => s.replace(/\s+/g, "");

export type GuardResult = { text: string; redacted: string[] };

/** Turn finished bodies of the student's functions back into "...". `functions` holds "name" or "Class.name". */
function redactFunctions(reply: string, functions: string[], own: string, redacted: string[]): string {
  if (!functions.length) return reply;
  const lines = reply.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const d = readDef(lines, i);
    // __init__, __next__ and friends turn up in any teaching example: only guard them inside the mission's own class.
    const hit = d && functions.find((f) => {
      const [cls, method] = f.includes(".") ? f.split(".") : [null, f];
      if (method !== d.name) return false;
      return !method.startsWith("__") || (cls !== null && enclosingClass(lines, i) === cls);
    });
    if (!d || !hit) {
      out.push(lines[i]);
      continue;
    }
    const fence = lines.findIndex((l, j) => j > d.sigEnd && /^\s*```/.test(l));
    const end = Math.min(blockEnd(lines, d.sigEnd + 1, d.indent), fence < 0 ? lines.length : fence);
    const code = d.rest || bodyCode(lines.slice(d.sigEnd + 1, end).join("\n"));
    if (/^(?:\.\.\.|pass|)$/.test(code.trim()) || (own && own.includes(squash(code)))) {
      out.push(lines[i]);
      continue;
    }
    if (!redacted.includes(hit)) redacted.push(hit);
    out.push(...lines.slice(i, d.sigEnd), lines[d.sigEnd].slice(0, d.colon + 1), " ".repeat(d.indent + 4) + "...");
    i = (d.rest ? d.sigEnd + 1 : end) - 1;
  }
  return out.join("\n");
}

function enclosingClass(lines: string[], at: number): string | null {
  const indent = lines[at].length - lines[at].trimStart().length;
  for (let i = at - 1; i >= 0; i--) {
    const c = lines[i].match(/^(\s*)class\s+([A-Za-z_]\w*)/);
    if (c && c[1].length < indent) return c[2];
  }
  return null;
}

export function redactBlanks(
  reply: string,
  blanks: string[],
  studentMessage = "",
  functions: string[] = [],
  updates: string[] = [],
  note = en.handler.blankedNote, // added under a reply that had an answer blanked out, in the student's language
): GuardResult {
  const own = squash(studentMessage);
  const redacted: string[] = [];
  let text = redactFunctions(reply, functions, own, redacted);
  for (const name of blanks) {
    // name = value   (not ==), up to the end of the line or a closing backtick
    const re = new RegExp(`(^|[^\\w.])(${name})([ \\t]*(?::[^=\\n]*)?=(?!=)[ \\t]*)([^\\n\`]*)`, "gm");
    text = text.replace(re, (whole, pre: string, n: string, _eq: string, rhs: string) => {
      const value = rhs.replace(/\s+#.*$/, "").trim();
      if (PLACEHOLDER.test(value)) return whole;
      if (own && own.includes(squash(`${n}=${value}`))) return whole; // the student's own line
      if (!redacted.includes(n)) redacted.push(n);
      return `${pre}${n} = ...`;
    });
  }
  // x += 5  (any shortcut) or  x = x + 5  on a variable the student has to update.
  for (const name of new Set([...blanks, ...updates])) {
    const re = new RegExp(
      `(^|[^\\w.])(${name})[ \\t]*(?:(\\*\\*|//|<<|>>|[-+*/%&|^])=(?!=)|=(?=[ \\t]*${name}\\b))[ \\t]*([^\\n\`]*)`, "gm",
    );
    text = text.replace(re, (whole, pre: string, n: string, op: string | undefined, rhs: string) => {
      const value = rhs.replace(/\s+#.*$/, "").trim();
      if (PLACEHOLDER.test(value)) return whole;
      if (own && own.includes(squash(`${n}${op ?? ""}=${value}`))) return whole;
      if (!redacted.includes(n)) redacted.push(n);
      return `${pre}${n} = ...`;
    });
  }
  if (redacted.length) {
    text += `\n\n> ${note}`;
  }
  return { text, redacted };
}
