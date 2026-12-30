// The page's side of public/game/python-worker.mjs: start Python, check main.py with the mission's own tests, and run it for the ending.

import type { Values } from "./camera.ts";

export type TestResult = { name: string; outcome: "passed" | "failed" | "skipped"; message: string };
export type CheckResult = { tests: TestResult[]; printed: string; stopped: boolean; code: string | null; facts: Facts };
/** The student's own values, by name, as text. They never leave the browser. */
export type Facts = Record<string, string>;
export type Ending = { facts: Facts; picture: string[]; poll: { name: string; go: boolean; note: string }[] };

/** What a camera's own little program (camera.ts) left behind. */
export type Ran = { values: Values; error: string; stopped: boolean; printed: string };

const CHECK_LIMIT_S = 10; // a whole test run, before Python is interrupted
const GRACE_MS = 3000; // after that, the worker is thrown away and started again

type Job = "check" | "ending" | "program";
type Waiting = { id: number; resolve: (r: unknown) => void; reject: (e: Error) => void };

export class PythonRunner {
  private worker: Worker | null = null;
  private flag: Uint8Array | null = null;
  private limit: ReturnType<typeof setTimeout> | undefined; // what a mission's own stopwatch asked for
  private cap: ReturnType<typeof setTimeout> | undefined; // the whole run
  private waiting: Waiting | null = null;
  private nextId = 1;
  ready: Promise<void> = Promise.resolve();

  private files: Record<string, string>;

  constructor(files: Record<string, string>) {
    this.files = files;
    this.start();
  }

  private start() {
    const worker = new Worker("/game/python-worker.mjs", { type: "module" });
    this.worker = worker;
    // Shared memory needs the two headers next.config.ts sends for /play. Without it, a stuck run restarts Python.
    const shared = globalThis.crossOriginIsolated ? new SharedArrayBuffer(1) : null;
    this.flag = shared && new Uint8Array(shared);
    this.ready = new Promise((resolve, reject) => {
      worker.onmessage = ({ data: m }) => {
        if (m.type === "ready") resolve();
        else if (m.type === "limit") this.stopAfter(m.seconds);
        else if (m.type === "done") this.settle(m.id, (w) => w.resolve(m.result));
        else if (m.type === "fatal") {
          reject(new Error(m.message));
          this.settle(m.id, (w) => w.reject(new Error(m.message)));
        }
      };
      worker.onerror = (e) => {
        reject(new Error(e.message || "worker failed"));
        if (this.waiting) this.settle(this.waiting.id, (w) => w.reject(new Error("worker failed")));
      };
    });
    worker.postMessage({ type: "init", files: this.files, flag: shared });
    this.ready.catch(() => {}); // whoever awaits it hears about it
  }

  private settle(id: number, tell: (w: Waiting) => void) {
    const w = this.waiting;
    if (!w || w.id !== id) return;
    this.waiting = null;
    this.clearTimers();
    tell(w);
  }

  private clearTimers() {
    clearTimeout(this.limit);
    clearTimeout(this.cap);
  }

  private stopAfter(seconds: number) {
    clearTimeout(this.limit);
    if (seconds) this.limit = setTimeout(() => this.interrupt(), seconds * 1000);
  }

  private interrupt() {
    if (this.flag) this.flag[0] = 2;
    const w = this.waiting;
    clearTimeout(this.cap);
    this.cap = setTimeout(() => {
      if (!w || this.waiting !== w) return;
      this.restart();
      w.resolve({ tests: [], printed: "", stopped: true, code: null, facts: {} } satisfies CheckResult);
    }, this.flag ? GRACE_MS : 0);
  }

  restart() {
    this.clearTimers();
    this.waiting = null;
    this.worker?.terminate();
    this.start();
  }

  private async ask<T>(m: { type: Job; main: string }): Promise<T> {
    await this.ready;
    if (this.waiting) throw new Error("busy");
    const id = this.nextId++;
    const answer = new Promise<T>((resolve, reject) => (this.waiting = { id, resolve: resolve as (r: unknown) => void, reject }));
    this.worker!.postMessage({ ...m, id });
    return answer;
  }

  /** The mission's own tests on this main.py. */
  check = (main: string) => this.run<CheckResult>("check", main);
  /** Runs `python main.py` and says what came out of it. */
  ending = (main: string) => this.run<Ending>("ending", main);
  /** Any small program. */
  program = async (code: string) => ({ values: {}, error: "", printed: "", ...(await this.run<Partial<Ran> & { stopped: boolean }>("program", code)) }) as Ran;

  private async run<T>(type: Job, main: string): Promise<T> {
    const answer = this.ask<T>({ type, main });
    await this.ready;
    clearTimeout(this.cap);
    if (this.waiting) this.cap = setTimeout(() => this.interrupt(), CHECK_LIMIT_S * 1000);
    return answer;
  }

  dispose() {
    this.clearTimers();
    this.waiting = null;
    this.worker?.terminate();
    this.worker = null;
  }
}
