// The small program inside every security camera, and what the agent has to do to it: make it play a tape of the empty room.
// These are extras of the game: they have nothing to do with main.py, the points or the debrief code. The numbers in them are
// new every time. What counts is what the camera does after the program has run: that is how it is checked.

/** What a program left behind: the type and the text of every simple value. */
export type Values = Record<string, { type: string; text: string }>;
/** What is wrong, as a key of play.camera.hints in lib/i18n. */
export type Trouble = "blank" | "retype" | "stillLive" | "notTape" | "needsBool" | "needsTrue" | "needsInt" | "needsFloat" | "wrongNumber" | "chopped" | "halfSwap";
export type Program = { code: string; check(v: Values, code: string): Trouble | null };

const pick = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
/** The right-hand side of the last line that gives `name` its value, without the comment. */
const given = (code: string, name: string) => [...code.matchAll(new RegExp(`^${name}[ \\t]*=(?!=)[ \\t]*([^#\\n]*)`, "gm"))].at(-1)?.[1].trim() ?? "";
const uses = (code: string, name: string, source: string) => new RegExp(`\\b${source}\\b`).test(given(code, name).replace(/(["']).*?\1/g, ""));
const blank = (v: Values, ...names: string[]) => names.some((n) => !v[n] || v[n].type === "ellipsis");
const close = (a: string, b: number) => Math.abs(Number(a) - b) < 1e-9;

const HEAD = (n: number, what: string) => `# CAMERA ${n}: the program inside the camera
# The guards watch what it sends. ${what}
`;

function feed(): Program {
  const tape = `empty room, ${pick(20, 23)}:${pick(10, 59)}`;
  return {
    code: `${HEAD(1, "Send them a tape.")}
live = "an agent in the room"
tape = "${tape}"      # recorded earlier tonight

# 1. The guards see whatever is stored in  feed.
#    Give it the value of the variable  tape  (don't type the text).
feed = ...

# 2. Play the tape again and again? Yes: store the bool for yes.
looping = ...
`,
    check(v, code) {
      if (blank(v, "feed", "looping")) return "blank";
      if (v.feed.text === "an agent in the room") return "stillLive";
      if (v.feed.text !== tape) return "notTape";
      if (!uses(code, "feed", "tape")) return "retype";
      if (v.looping.type !== "bool") return "needsBool";
      return v.looping.text === "True" ? null : "needsTrue";
    },
  };
}

function swap(): Program {
  const [secs, dark] = [pick(31, 58), pick(3, 9)];
  return {
    code: `${HEAD(2, "The tape is in the wrong place.")}
tape_seconds = "${secs}"     # the tape's length, as text

# 1. The tape starts with ${dark} dark seconds that must not be shown.
#    Turn tape_seconds into an int, and take ${dark} away from it.
play_seconds = ...

on_screen = "live picture"
in_player = "tape"

# 2. Swap the two values, so that the tape is on the guards' screen.
#    Use the variables. Your swap goes on the next line:

`,
    check(v, code) {
      if (blank(v, "play_seconds", "on_screen", "in_player")) return "blank";
      if (v.play_seconds.type !== "int") return "needsInt";
      if (!close(v.play_seconds.text, secs - dark)) return "wrongNumber";
      if (!uses(code, "play_seconds", "tape_seconds")) return "retype";
      if (v.on_screen.text === v.in_player.text) return "halfSwap";
      if (v.on_screen.text !== "tape") return "stillLive";
      return /^\s*on_screen\s*=\s*["']tape/m.test(code) ? "retype" : null;
    },
  };
}

function signal(): Program {
  const [secs, channel, noise] = [pick(21, 48) + pick(1, 9) / 10, pick(2, 9), pick(1, 9)];
  return {
    code: `${HEAD(1, "Send them a tape.")}
tape_length = "${secs}"     # seconds, but it is text

# 1. The player needs a number with a decimal point: make it a float.
loop_seconds = ...

signal = ${channel} + ${noise}j            # a complex number

# 2. The REAL part of  signal  is the camera's channel.
#    Read it out of  signal  (don't type it).
channel = ...
`,
    check(v, code) {
      if (blank(v, "loop_seconds", "channel")) return "blank";
      if (v.loop_seconds.type !== "float") return "needsFloat";
      if (!close(v.loop_seconds.text, secs)) return "wrongNumber";
      if (!uses(code, "loop_seconds", "tape_length")) return "retype";
      if (!close(v.channel.text, channel)) return "wrongNumber";
      return uses(code, "channel", "signal") ? null : "retype";
    },
  };
}

function rounding(): Program {
  const secs = pick(21, 48) + pick(6, 9) / 10;
  const clear = [true, true, false].sort(() => Math.random() - 0.5);
  const py = (b: boolean) => (b ? "True" : "False");
  return {
    code: `${HEAD(2, "Send them a tape.")}
tape_length = "${secs}"     # seconds, but it is text

# 1. The player only takes WHOLE seconds: the nearest one, as an int.
loop_seconds = ...

# True = nobody is in that picture
picture_1 = ${py(clear[0])}
picture_2 = ${py(clear[1])}
picture_3 = ${py(clear[2])}

# 2. How many pictures can be used? Add the three up with  +
clean_pictures = ...
`,
    check(v, code) {
      if (blank(v, "loop_seconds", "clean_pictures")) return "blank";
      if (v.loop_seconds.type !== "int") return "needsInt";
      if (close(v.loop_seconds.text, Math.floor(secs))) return "chopped";
      if (!close(v.loop_seconds.text, Math.round(secs))) return "wrongNumber";
      if (!uses(code, "loop_seconds", "tape_length")) return "retype";
      if (v.clean_pictures.type !== "int") return "needsInt";
      if (!close(v.clean_pictures.text, clear.filter(Boolean).length)) return "wrongNumber";
      return uses(code, "clean_pictures", "picture_1") ? null : "retype";
    },
  };
}

/** Only what the student knows by the time they stand in that room: camera n of a level, in the order of levels.ts. */
const PROGRAMS: Record<string, (() => Program)[]> = {
  "01_variables_and_data_types": [feed, swap],
  "02_numeric_types": [signal, rounding],
};
export const programFor = (slug: string, cam: number): Program | null => PROGRAMS[slug]?.[cam]?.() ?? null;
