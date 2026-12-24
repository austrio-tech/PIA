// Real Python for the game: Pyodide in a worker, so a slow or endless program never freezes the page.
// In:  { type: "init", files, flag }   { type: "check" | "play", id, main, columns, lines }
// Out: { type: "ready" }   { type: "done", id, result }   { type: "text", text }   { type: "limit", seconds }   { type: "fatal" }

const PYODIDE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
let py;
let flag = null; // shared with the page, which writes 2 in it to interrupt Python

const say = (m) => postMessage(m);

async function init({ files, flag: shared }) {
  const { loadPyodide } = await import(PYODIDE + "pyodide.mjs");
  py = await loadPyodide({ indexURL: PYODIDE, stderr() {} });
  await py.loadPackage(["pytest"], { messageCallback() {} });
  if (shared) {
    flag = new Uint8Array(shared);
    py.setInterruptBuffer(flag);
  }
  py.registerJsModule("page", {
    limit(seconds) {
      if (!seconds && flag) flag[0] = 0;
      say({ type: "limit", seconds });
    },
  });
  const dec = new TextDecoder();
  py.setStdout({
    isatty: true,
    write(bytes) {
      say({ type: "text", text: dec.decode(bytes, { stream: true }) });
      return bytes.length;
    },
  });
  const kit = await fetch(new URL("./kit.py", import.meta.url));
  if (!kit.ok) throw new Error("kit.py: " + kit.status);
  py.FS.writeFile("/home/pyodide/kit.py", await kit.text());
  py.pyimport("kit").setup(JSON.stringify(files));
  await py.runPythonAsync("import pytest"); // so the first check is quick
  say({ type: "ready" });
}

onmessage = async ({ data: m }) => {
  try {
    if (m.type === "init") return await init(m);
    if (flag) flag[0] = 0;
    const kit = py.pyimport("kit");
    const result = m.type === "check" ? JSON.parse(kit.check(m.main)) : (kit.play(m.main, m.columns, m.lines), null);
    say({ type: "done", id: m.id, result });
  } catch (e) {
    say({ type: "fatal", id: m.id, message: String(e).slice(-600) });
  }
};
