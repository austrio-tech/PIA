// main.py, cut at its own "LOCK n" or "STATION n" headers, so a terminal in the game can show just its own part of the file.

export type Part = { lock: number; title: string; start: number; end: number; firstLine: number };

const HEADER = /^# -{5,}[ \t]*\n# (?:LOCK|STATION|STEP) (\d+): (.+)\n/gm;
const FOOTER = /^# ={5,}[ \t]*\n#\s+MISSION CONTROL/m;

export function partsOf(main: string): Part[] {
  const heads = [...main.matchAll(HEADER)];
  const from = heads.at(-1)?.index ?? 0;
  const foot = main.slice(from).search(FOOTER);
  const end = foot === -1 ? main.length : from + foot;
  const parts = heads.map((m, i) => ({
    lock: Number(m[1]),
    title: m[2].trim(),
    start: m.index,
    end: heads[i + 1]?.index ?? end,
    firstLine: main.slice(0, m.index).split("\n").length,
  }));
  // A step 0 has no terminal of its own: it belongs to the first one.
  if (parts[0]?.lock === 0 && parts[1]) parts.splice(0, 2, { ...parts[0], lock: parts[1].lock, title: `${parts[0].title} + ${parts[1].title}`, end: parts[1].end });
  return parts;
}

/** The comment block at the top: briefing and toolkit, without the # signs. */
export function toolkitOf(main: string): string {
  const top = main.slice(0, main.search(/^# -{5,}/m));
  const lines = top.split("\n").map((l) => l.replace(/^# ? ? ?/, ""));
  const at = lines.findIndex((l) => /TOOLKIT/.test(l));
  return lines.slice(Math.max(0, at)).filter((l) => !/^=+$/.test(l.trim())).join("\n").trim();
}
