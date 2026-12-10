// What the Handler (the course chatbot) is allowed to know about a mission, and
// which part of it a question is about. Pure functions: no database, no Next.
//
// The Handler sees the student's own file (main.py, which has no answers) and,
// for the part in focus, the hint messages of test_main.py with every stored
// right answer cut out. It never sees mission_control.py.

export type Part = {
  key: string; // "lock3", or the first word of a numberless heading ("entrance")
  label: string; // "Lock 3: Type Detective"
  aliases: string[]; // every unit named in the part: ["step5", "layer1", "layer2", "layer3"]
  title: string; // "type detective" (lowercase, for matching)
  text: string; // the part's source in main.py
  blanks: string[]; // variables the student fills in here (written as  name = ...)
};

export type MissionDoc = {
  briefing: string; // the top of main.py, before the first part
  body: string; // main.py without the "no need to edit below this line" tail
  parts: Part[];
  blanks: string[];
};

const RULE = /^#\s*-{5,}\s*$/;
const BIG_RULE = /^#\s*={5,}\s*$/;
const UNIT_HEAD = /^#\s*(?:THE\s+)?([A-Za-z]+)\s+(\d{1,2})\s*:\s*(.*)$/;
const PLAIN_HEAD = /^#\s*((?:THE\s+)?[A-Za-z][A-Za-z ]*?)\s*:\s*(.*)$/;
const BLANK = /^([A-Za-z_]\w*)\s*=\s*(?:\.\.\.|Ellipsis)\s*(?:#.*)?$/;
const ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

export function titleCase(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s\-/(])([a-z])/g, (_m, pre: string, c: string) => pre + c.toUpperCase())
    .trim();
}

/** "THE KEYPAD DOOR                ==   !=" -> "THE KEYPAD DOOR" */
function cleanTitle(raw: string): string {
  return raw.split(/\s{3,}/)[0].trim();
}

export function blankNames(source: string): string[] {
  const names: string[] = [];
  for (const line of source.replace(/\r\n/g, "\n").split("\n")) {
    const m = line.match(BLANK);
    if (m && !names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/** Split main.py into its briefing and its parts (locks, stations, steps...). */
export function parseMission(mainPy: string): MissionDoc {
  let lines = mainPy.replace(/\r\n/g, "\n").split("\n");

  // Drop the "you don't need to edit anything below this line" tail.
  const tail = lines.findIndex((l) => /need to edit anything below/i.test(l));
  if (tail > 0) {
    let cut = tail;
    while (cut > 0 && !BIG_RULE.test(lines[cut - 1]) && tail - cut < 3) cut--;
    lines = lines.slice(0, BIG_RULE.test(lines[cut - 1] ?? "") ? cut - 1 : cut);
  }

  // A part starts with a header block:  # ----- / # HEADING / ... / # -----
  const starts: number[] = [];
  for (let i = 0; i < lines.length - 2; i++) {
    if (!RULE.test(lines[i]) || RULE.test(lines[i + 1]) || !lines[i + 1].startsWith("#")) continue;
    let j = i + 1;
    while (j < lines.length && j - i < 16 && lines[j].startsWith("#") && !RULE.test(lines[j])) j++;
    if (j < lines.length && RULE.test(lines[j])) {
      starts.push(i);
      i = j; // skip past the closing rule
    }
  }

  const parts: Part[] = [];
  starts.forEach((start, n) => {
    const end = n + 1 < starts.length ? starts[n + 1] : lines.length;
    const chunk = lines.slice(start, end);
    const text = chunk.join("\n").trimEnd();
    const heading = chunk[1];
    const aliases: string[] = [];
    for (const line of chunk) {
      const u = line.match(UNIT_HEAD);
      if (u) {
        const alias = u[1].toLowerCase() + Number(u[2]);
        if (!aliases.includes(alias)) aliases.push(alias);
      }
    }
    let key: string;
    let label: string;
    let title: string;
    const u = heading.match(UNIT_HEAD);
    if (u) {
      key = u[1].toLowerCase() + Number(u[2]);
      title = cleanTitle(u[3]);
      label = `${titleCase(u[1])} ${Number(u[2])}: ${titleCase(title)}`;
    } else {
      const p = heading.match(PLAIN_HEAD);
      const name = p ? p[1] : heading.replace(/^#\s*/, "");
      title = cleanTitle(p ? p[2] : name);
      key = name.toLowerCase().replace(/^the\s+/, "").split(/\s+/)[0] || `part${n + 1}`;
      label = p ? `${titleCase(name)}: ${titleCase(title)}` : titleCase(name);
      if (!aliases.includes(key)) aliases.push(key);
    }
    parts.push({ key, label, aliases, title: title.toLowerCase(), text, blanks: blankNames(text) });
  });

  const briefing = lines.slice(0, starts[0] ?? lines.length).join("\n").trim();
  const body = lines.join("\n").trimEnd();
  return { briefing, body, parts, blanks: blankNames(body) };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9_]+/g, " ").trim();

/**
 * Which parts of the mission a question is about, best match first (at most 2):
 * "lock 3", "the third lock", "test_lock3_...", a variable name, or a part's title.
 */
export function detectParts(question: string, doc: MissionDoc): Part[] {
  const text = question.toLowerCase();
  const found: Part[] = [];
  const add = (p: Part | undefined) => {
    if (p && !found.includes(p)) found.push(p);
  };
  const byAlias = (alias: string) => doc.parts.find((p) => p.aliases.includes(alias));

  // "lock 3", "lock3", "layers 4", "zone #2"
  for (const m of text.matchAll(/\b([a-z]+)\s*(?:no\.?|number|#)?\s*(\d{1,2})\b/g)) {
    add(byAlias(m[1] + Number(m[2])) ?? byAlias(m[1].replace(/s$/, "") + Number(m[2])));
  }
  for (const m of text.matchAll(new RegExp(`\\b(${ORDINALS.join("|")})\\s+([a-z]+)`, "g")))
    add(byAlias(m[2] + (ORDINALS.indexOf(m[1]) + 1)));
  for (const m of text.matchAll(/\btest_([a-z]+)(\d+)/g)) add(byAlias(m[1] + Number(m[2])));
  for (const p of doc.parts) {
    if (p.blanks.some((b) => new RegExp(`\\b${b}\\b`).test(question))) add(p);
  }
  const words = ` ${norm(question)} `;
  for (const p of doc.parts) {
    const t = norm(p.title);
    if (t.length >= 6 && words.includes(` ${t} `)) add(p);
    if (!/\d/.test(p.key) && words.includes(` ${p.key} `)) add(p);
  }
  return found.slice(0, 2);
}

export type MissionRef = { slug: string; number: number; title: string };

/** A mission named in the question ("operation python vault", "mission 3"), if any. */
export function detectMission<M extends MissionRef>(question: string, missions: M[]): M | null {
  const words = ` ${norm(question)} `;
  for (const m of missions) {
    const t = norm(m.title).replace(/^(operation|the)\s+/, "");
    if (t.length >= 5 && words.includes(` ${t} `)) return m;
  }
  const n = question.toLowerCase().match(/\b(?:mission|lesson|operation)\s*(?:no\.?|number|#)?\s*(\d{1,3})\b/);
  if (n) return missions.find((m) => m.number === Number(n[1])) ?? null;
  return null;
}

/** test_main.py with every stored right answer cut out. */
export function cleanTests(testPy: string): string {
  return testPy
    .replace(/\r\n/g, "\n")
    .replace(/^_[A-Z0-9_]*DATA\s*=\s*[{[][\s\S]*?^[}\]]\s*$/gm, "# (the right answers are kept out of sight)")
    .replace(/^from\s+mission_control\s+import[^\n]*\n?/gm, "")
    .replace(/_unpack\((?:[^()\n]|\([^()\n]*\))*\)/g, "HIDDEN_ANSWER")
    .replace(/\b_[A-Z0-9_]*DATA\[[^\]\n]*\]/g, "HIDDEN_ANSWER")
    .replace(/\b_[A-Z0-9_]*DATA\b/g, "HIDDEN_ANSWERS")
    .replace(/\b_unpack\b/g, "hidden_check");
}

/** The bits of the (cleaned) tests that belong to the parts in focus. */
export function testsFor(testPy: string, parts: Part[], maxChars = 9000): string {
  if (!parts.length) return "";
  const chunks = cleanTests(testPy).split(/\n[ \t]*\n[ \t]*\n+/);
  const picked: string[] = [];
  let size = 0;
  for (const chunk of chunks) {
    if (/right answers are kept out of sight/.test(chunk)) continue;
    const hit = parts.some(
      (p) =>
        p.blanks.some((b) => new RegExp(`\\b${b}\\b`).test(chunk)) ||
        p.aliases.some((a) => new RegExp(`\\btest_${a}_`).test(chunk)) ||
        new RegExp(`^#\\s*(?:THE\\s+)?${p.label.split(":")[0].replace(/\s+/g, "\\s+")}\\s*:`, "im").test(chunk),
    );
    if (!hit) continue;
    if (size + chunk.length > maxChars) break;
    picked.push(chunk.trim());
    size += chunk.length;
  }
  return picked.join("\n\n\n");
}
