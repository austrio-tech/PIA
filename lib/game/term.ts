// A small terminal: enough of one (text, \r, \n, colours, cursor up/down/left/right, erase) to show a mission's finale.

export type Cell = { ch: string; color: number; bold: boolean; dim: boolean };

export class Term {
  rows: Cell[][] = [[]];
  private x = 0;
  private y = 0;
  private color = 0;
  private bold = false;
  private dim = false;
  private rest = "";
  version = 0;

  readonly columns: number;
  readonly lines: number;

  constructor(columns: number, lines: number) {
    this.columns = columns;
    this.lines = lines;
  }

  write(s: string) {
    let text = this.rest + s;
    this.rest = "";
    const cut = text.match(/\x1b(\[[0-9;?]*)?$/); // a code split over two writes
    if (cut) {
      this.rest = cut[0];
      text = text.slice(0, cut.index);
    }
    for (const m of text.matchAll(/\x1b\[([0-9;?]*)([A-Za-z])|([\s\S])/g)) {
      if (m[2]) this.code(m[1], m[2]);
      else this.put(m[3]);
    }
    this.version++;
  }

  private row(y: number) {
    while (this.rows.length <= y) this.rows.push([]);
    return this.rows[y];
  }

  private put(ch: string) {
    if (ch === "\r") this.x = 0;
    else if (ch === "\n") {
      this.x = 0;
      this.row(++this.y);
    } else if (ch === "\b") this.x = Math.max(0, this.x - 1);
    else if (ch >= " ") {
      if (this.x >= this.columns) this.put("\n");
      const row = this.row(this.y);
      while (row.length < this.x) row.push({ ch: " ", color: 0, bold: false, dim: false });
      row[this.x++] = { ch, color: this.color, bold: this.bold, dim: this.dim };
    }
  }

  private code(args: string, kind: string) {
    const n = Number(args) || 1;
    if (kind === "A") this.y = Math.max(0, this.rows.length - this.lines, this.y - n);
    else if (kind === "B") this.row((this.y += n));
    else if (kind === "C") this.x = Math.min(this.columns - 1, this.x + n);
    else if (kind === "D") this.x = Math.max(0, this.x - n);
    else if (kind === "G") this.x = n - 1;
    else if (kind === "K") this.row(this.y).splice(args === "2" ? 0 : this.x);
    else if (kind === "J" && args !== "1") {
      this.row(this.y).splice(this.x);
      this.rows.length = this.y + 1;
    } else if (kind === "m")
      for (const c of (args || "0").split(";").map(Number)) {
        if (c === 0) (this.color = 0), (this.bold = this.dim = false);
        else if (c === 1) this.bold = true;
        else if (c === 2) this.dim = true;
        else if (c === 22) this.bold = this.dim = false;
        else if (c === 39) this.color = 0;
        else if ((c >= 30 && c <= 37) || (c >= 90 && c <= 97)) this.color = c;
      }
  }

  /** Once a line with this text appears, removes it and the frame above it. */
  cutAt(text: string): boolean {
    const at = this.rows.findIndex((r) => r.map((c) => c.ch).join("").includes(text));
    if (at < 0) return false;
    let from = at;
    while (from > 0 && /^[\s=]*$/.test(this.rows[from - 1].map((c) => c.ch).join(""))) from--;
    this.rows.length = from;
    this.version++;
    return true;
  }

  /** The last screenful, as a terminal window would show it. */
  visible(): Cell[][] {
    return this.rows.slice(Math.max(0, this.rows.length - this.lines));
  }
}

const COLORS: Record<number, string> = {
  0: "#d7e0ea", 30: "#5d6877", 31: "#ff6464", 32: "#3ddc8f", 33: "#f2b33d", 34: "#6aa7ff", 35: "#d58bff", 36: "#62c8f5",
  37: "#e6ebf1", 90: "#7b8797", 91: "#ff7b7b", 92: "#4ff0a2", 93: "#ffcf5c", 94: "#86b8ff", 95: "#e3a6ff", 96: "#86dcff", 97: "#ffffff",
};

/** Draws the terminal on a canvas (the vault's big screen). */
export function drawTerm(ctx: CanvasRenderingContext2D, term: Term, font: string) {
  const { width, height } = ctx.canvas;
  ctx.fillStyle = "#05080c";
  ctx.fillRect(0, 0, width, height);
  const cw = (width * 0.96) / term.columns;
  const ch = (height * 0.96) / term.lines;
  const size = Math.min(ch * 0.86, cw / 0.6);
  ctx.textBaseline = "middle";
  term.visible().forEach((row, y) =>
    row.forEach((c, x) => {
      if (c.ch === " ") return;
      ctx.font = `${c.bold ? 700 : 400} ${size}px ${font}`;
      ctx.globalAlpha = c.dim ? 0.5 : 1;
      ctx.fillStyle = COLORS[c.color] ?? COLORS[0];
      ctx.fillText(c.ch, width * 0.02 + x * cw, height * 0.02 + (y + 0.5) * ch);
    }),
  );
  ctx.globalAlpha = 1;
}
