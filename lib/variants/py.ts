// Python values on the server: the same prelude code the sandbox runs (prelude.ts), loaded once
// here, so repr() on the server and inside a generator can never disagree.

import { PRELUDE } from "./prelude.ts";

export type PyValue =
  | { $: "none" }
  | { $: "bool"; v: boolean }
  | { $: "int"; v: string }
  | { $: "float"; v: number | "-0" }
  | { $: "str"; v: string }
  | { $: "type"; v: string }
  | { $: "list" | "tuple"; v: PyValue[] }
  | { $: "dict"; v: [PyValue, PyValue][] };

type PyApi = {
  norm(v: unknown): PyValue;
  repr(v: unknown): string;
  text(v: unknown): string;
  literal(v: unknown): string;
};

// The prelude is our own code (no user input), evaluated once at start-up.
const api = new Function(`${PRELUDE}\nreturn __py;`)() as PyApi;

/** Python repr(value). */
export const pyRepr = (v: PyValue): string => api.repr(v);
/** Python str(value), for prose in comments. */
export const pyText = (v: PyValue): string => api.text(v);
/** A Python source literal (strings in double quotes), for code. */
export const pyLiteral = (v: PyValue): string => api.literal(v);
/** Check and normalise a value that came from a generator. */
export const pyNorm = (v: unknown): PyValue => api.norm(v);
