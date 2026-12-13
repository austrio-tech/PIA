// Developer check: the prelude's Python rules (lib/variants/prelude.ts) must match real Python 3.
// Compares repr(), str(), source literals and every helper on thousands of random values, on the
// server (Node) and inside the QuickJS sandbox.
//
//   node scripts/check-py.mjs [count]

import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";
import variant from "@jitl/quickjs-singlefile-cjs-release-sync";
import { PRELUDE } from "../lib/variants/prelude.ts";

const COUNT = Number(process.argv[2] ?? 3000);
const host = new Function(`${PRELUDE}\nreturn { py: __py, makeRng: __makeRng };`)();
const py = host.py;
const rng = host.makeRng(1, 2, 3, 4);

// ---------------------------------------------------------------- random values
const CHARS = [..."abcXYZ019 _-.,!?", "'", '"', "\\", "\n", "\t", "\r", "\x00", "\x07", "\x1f", "\x7f", "\x80", "\xa0", "\xad",
  "\xe9", "\xff", "Ā", "​", " ", "　", "", "中", "😀", "\ud800", "{", "}", "%"];
const randStr = (max = 12) => Array.from({ length: rng.int(0, max) }, () => rng.choice(CHARS)).join("");
function randFloat() {
  switch (rng.int(0, 9)) {
    case 0: return rng.int(-50, 50) / rng.choice([1, 2, 4, 8, 10, 100, 1000]);
    case 1: return rng.choice([0, -0, 0.1, 0.2, 0.30000000000000004, 1e16, 1e15, 1e-4, 1e-5, 9999999999999998, 123456789012345680, 1.5e300, 5e-324, 2.5, 0.5, 1.0, -1.5, 1e22, 1e21]);
    case 2: return (rng.random() - 0.5) * 10 ** rng.int(-30, 30);
    case 3: { const b = new DataView(new ArrayBuffer(8)); b.setUint32(0, rng.int(0, 2 ** 32 - 1)); b.setUint32(4, rng.int(0, 2 ** 32 - 1)); const x = b.getFloat64(0); return isFinite(x) ? x : 1.25; }
    case 4: return rng.int(-1000000, 1000000) / 10 ** rng.int(0, 6);
    case 5: return rng.int(0, 2 ** 31) * 2 ** rng.int(-60, 60);
    default: return Math.round((rng.random() * 200 - 100) * 1000) / 1000;
  }
}
function randValue(depth = 0) {
  const k = rng.int(0, depth > 1 ? 6 : 9);
  switch (k) {
    case 0: return py.none;
    case 1: return py.bool(rng.chance());
    case 2: return rng.chance(0.8) ? py.int(rng.int(-10000, 10000)) : py.int(BigInt(rng.int(1, 9)) * 10n ** BigInt(rng.int(15, 40)) * (rng.chance() ? -1n : 1n));
    case 3: case 4: return py.float(randFloat());
    case 5: case 6: return py.str(randStr());
    case 7: return py.list(Array.from({ length: rng.int(0, 4) }, () => randValue(depth + 1)));
    case 8: return py.tuple(Array.from({ length: rng.int(0, 3) }, () => randValue(depth + 1)));
    default: return rng.chance() ? py.type(rng.choice(["int", "float", "str", "bool", "list", "NoneType"])) :
      py.dict(Array.from({ length: rng.int(0, 3) }, (_, i) => [rng.chance() ? py.str(randStr(4) + i) : py.int(i), randValue(depth + 1)]));
  }
}

// ---------------------------------------------------------------- helper cases
const cases = [];
const add = (fn, args, pyExpr) => cases.push({ fn, args, pyExpr });
for (let i = 0; i < COUNT; i++) {
  const a = rng.int(-60, 60), b = rng.choice([-7, -3, -2, -1, 1, 2, 3, 5, 7, 10]);
  add("floordiv", [a, b], `${a} // ${b}`);
  add("mod", [a, b], `${a} % ${b}`);
  const fa = randFloat(), fb = rng.choice([-2.5, -1, 0.1, 0.3, 1.5, 2, 3.7, 10]);
  add("floordiv", [py.float(fa), py.float(fb)], `float.fromhex(${JSON.stringify(toHex(fa))}) // ${fb}`);
  add("mod", [py.float(fa), py.float(fb)], `float.fromhex(${JSON.stringify(toHex(fa))}) % ${fb}`);
  const r = randFloat(), nd = rng.int(-2, 6);
  add("round", [py.float(r), nd], `round(float.fromhex(${JSON.stringify(toHex(r))}), ${nd})`);
  add("round", [py.float(r)], `round(float.fromhex(${JSON.stringify(toHex(r))}))`);
  add("fixed", [py.float(r), Math.max(nd, 0)], `format(float.fromhex(${JSON.stringify(toHex(r))}), ".${Math.max(nd, 0)}f")`);
  const ri = rng.int(-100000, 100000), ndi = rng.int(-4, 2);
  add("round", [ri, ndi], `round(${ri}, ${ndi})`);
  const s = randStr(10).replace(/[𐀀-\udfff]/g, "") + rng.choice(["", " hello world", "  a  b  ", "it's o'clock", "x-y_z 9a"]);
  const sj = JSON.stringify(s);
  for (const m of ["title", "capitalize", "swapcase", "strip", "lstrip", "rstrip"]) add(m, [s], `${sj}.${m}()`);
  const w = rng.int(0, 20), fill = rng.choice([" ", "*", "-"]);
  for (const m of ["center", "ljust", "rjust"]) add(m, [s, w, fill], `${sj}.${m}(${w}, ${JSON.stringify(fill)})`);
  const zs = rng.choice(["42", "-7", "+3", "abc", "", "-"]);
  add("zfill", [zs, w], `${JSON.stringify(zs)}.zfill(${w})`);
  const ms = rng.int(-1, 3);
  add("split", [s, null, ms], `${sj}.split(None, ${ms})`);
  const sep = rng.choice([" ", "a", "-", "o'"]);
  add("split", [s, sep, ms], `${sj}.split(${JSON.stringify(sep)}, ${ms})`);
  const sub = rng.choice(["a", " ", "", "ll", "o"]);
  add("count", [s, sub], `${sj}.count(${JSON.stringify(sub)})`);
  const times = rng.int(-1, 2);
  add("replace", [s, sub, "<>", times], `${sj}.replace(${JSON.stringify(sub)}, "<>", ${times})`);
  const st = rng.choice([null, rng.int(-12, 12)]), sp = rng.choice([null, rng.int(-12, 12)]), stp = rng.choice([null, 1, 2, 3, -1, -2]);
  const py3 = (x) => (x === null ? "" : String(x));
  add("slice", [s, st, sp, stp], `${sj}[${py3(st)}:${py3(sp)}:${py3(stp)}]`);
}
function toHex(x) { return py.repr(py.float(x)) === "-0.0" ? "-0x0p+0" : floatHex(x); }
function floatHex(x) {
  if (x === 0) return Object.is(x, -0) ? "-0x0p+0" : "0x0p+0";
  const b = new DataView(new ArrayBuffer(8)); b.setFloat64(0, x);
  const hi = b.getUint32(0), lo = b.getUint32(4);
  const sign = hi >>> 31 ? "-" : "", exp = (hi >>> 20) & 0x7ff;
  const mant = ((BigInt(hi & 0xfffff) << 32n) | BigInt(lo)).toString(16).padStart(13, "0");
  return exp === 0 ? `${sign}0x0.${mant}p-1022` : `${sign}0x1.${mant}p${exp - 1023}`;
}

// ---------------------------------------------------------------- run on the host and in the sandbox
const values = Array.from({ length: COUNT }, () => randValue());
const hostValues = values.map((v) => [py.repr(v), py.text(v), py.literal(v)]);
const hostHelpers = cases.map((c) => { try { return py.repr(py.norm(py[c.fn](...c.args))); } catch (e) { return `ERROR ${e.message}`; } });

const QuickJS = await newQuickJSWASMModuleFromVariant(variant);
const vm = QuickJS.newContext();
const payload = JSON.stringify({ values, cases: cases.map((c) => ({ fn: c.fn, args: c.args })) }, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
const evalRes = vm.evalCode(`${PRELUDE}
var IN = ${JSON.stringify(payload)};
var P = JSON.parse(IN);
JSON.stringify({
  values: P.values.map(function (v) { return [__py.repr(v), __py.text(v), __py.literal(v)]; }),
  helpers: P.cases.map(function (c) { try { return __py.repr(__py.norm(__py[c.fn].apply(null, c.args.map(function (a) { return (a && a.$ === "int") ? a : a; })))); } catch (e) { return "ERROR " + e.message; } }),
})`);
const sandbox = JSON.parse(vm.getString(vm.unwrapResult(evalRes)));
vm.dispose();

// ---------------------------------------------------------------- real Python
const dir = mkdtempSync(join(tmpdir(), "pia-py-"));
writeFileSync(join(dir, "in.json"), JSON.stringify({ values, exprs: cases.map((c) => c.pyExpr) }));
writeFileSync(join(dir, "check.py"), String.raw`
import ast, json, sys
TYPES = {"int": int, "float": float, "str": str, "bool": bool, "list": list, "tuple": tuple, "dict": dict,
         "NoneType": type(None)}
def dec(t):
    k = t["$"]
    if k == "none": return None
    if k == "bool": return t["v"]
    if k == "int": return int(t["v"])
    if k == "float": return -0.0 if t["v"] == "-0" else float(t["v"])
    if k == "str": return t["v"]
    if k == "type": return TYPES[t["v"]]
    if k == "list": return [dec(x) for x in t["v"]]
    if k == "tuple": return tuple(dec(x) for x in t["v"])
    if k == "dict": return {dec(a): dec(b) for a, b in t["v"]}
data = json.load(open(sys.argv[1], encoding="utf-8"))
out = {"values": [], "helpers": []}
for t in data["values"]:
    v = dec(t)
    out["values"].append([repr(v), str(v)])
for e in data["exprs"]:
    try:
        out["helpers"].append(repr(eval(e)))
    except Exception as err:
        out["helpers"].append("ERROR " + type(err).__name__)
json.dump(out, open(sys.argv[2], "w", encoding="utf-8"))
`);
const pyRun = spawnSync("python", ["-I", join(dir, "check.py"), join(dir, "in.json"), join(dir, "out.json")], { encoding: "utf8" });
if (pyRun.status !== 0) { console.log(pyRun.stderr); process.exit(1); }
const real = JSON.parse((await import("node:fs")).readFileSync(join(dir, "out.json"), "utf8"));

// literal() must read back as the same value in Python
writeFileSync(join(dir, "lit.json"), JSON.stringify(hostValues.map((h, i) => [h[2], hostValues[i][0]])));
writeFileSync(join(dir, "lit.py"), String.raw`
import ast, json, sys
bad = []
for lit, rep in json.load(open(sys.argv[1], encoding="utf-8")):
    try:
        v = eval(lit, {"__builtins__": {"type": type, "int": int, "float": float, "str": str, "bool": bool, "list": list, "tuple": tuple, "dict": dict}})
        if repr(v) != rep: bad.append([lit, repr(v), rep])
    except Exception as err:
        bad.append([lit, type(err).__name__, rep])
print(json.dumps(bad[:5])); print(len(bad))
`);
const litRun = spawnSync("python", ["-I", join(dir, "lit.py"), join(dir, "lit.json")], { encoding: "utf8" });
rmSync(dir, { recursive: true, force: true });

let failures = 0;
const report = (label, list) => {
  console.log(`${list.length ? "FAIL" : "PASS"}  ${label}${list.length ? `: ${list.length} differ` : ""}`);
  for (const x of list.slice(0, 6)) console.log("      ", JSON.stringify(x));
  failures += list.length;
};
const strip = (s) => (s.startsWith("ERROR") ? "ERROR" : s);
report(`repr() on ${COUNT} values (server)`, values.flatMap((v, i) => (hostValues[i][0] === real.values[i][0] ? [] : [[hostValues[i][0], real.values[i][0]]])));
report(`str() on ${COUNT} values (server)`, values.flatMap((v, i) => (hostValues[i][1] === real.values[i][1] ? [] : [[hostValues[i][1], real.values[i][1]]])));
report(`repr/str/literal: sandbox = server`, values.flatMap((v, i) => (JSON.stringify(sandbox.values[i]) === JSON.stringify(hostValues[i]) ? [] : [[sandbox.values[i], hostValues[i]]])));
const litBad = Number(litRun.stdout.trim().split("\n").pop());
report("literal() reads back as the same value in Python", litBad ? [litRun.stdout.trim()] : []);
report(`${cases.length} helper calls (server) = Python`, cases.flatMap((c, i) => (strip(hostHelpers[i]) === strip(real.helpers[i]) ? [] : [[c.pyExpr, hostHelpers[i], real.helpers[i]]])));
report(`helper calls: sandbox = server`, cases.flatMap((c, i) => (sandbox.helpers[i] === hostHelpers[i] ? [] : [[c.pyExpr, sandbox.helpers[i], hostHelpers[i]]])));
console.log(failures ? `\n${failures} difference(s).` : "\nThe prelude matches Python.");
process.exit(failures ? 1 : 0);
