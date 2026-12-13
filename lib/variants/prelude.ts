// The "prelude": plain JavaScript that every lesson generator can use. It runs in two places:
//   1. inside the QuickJS sandbox, before a generator (see sandbox.ts), and
//   2. once on the server (see py.ts), so the server's repr() is the very same code.
// Keep it plain ES2020 with no imports. It must behave exactly like Python 3:
// scripts/check-py.mjs compares it with real Python on thousands of values.
//
// Python values travel as tagged JSON: {"$": "int", "v": "12"}, {"$": "float", "v": 1.5},
// {"$": "str", "v": "hi"}, {"$": "bool", "v": true}, {"$": "none"}, {"$": "list", "v": [...]},
// {"$": "tuple", "v": [...]}, {"$": "dict", "v": [[k, v], ...]}, {"$": "type", "v": "int"}.
// Generators may also use plain JS values: a whole number is an int, any other number a float,
// a string a str, true/false a bool, null None, an array a list. A whole-number float needs py.float(2).

export const PRELUDE = String.raw`
var __py = (function () {
  "use strict";

  function tag(t, v) { return v === undefined ? { $: t } : { $: t, v: v }; }
  function isTag(x) { return x !== null && typeof x === "object" && !Array.isArray(x) && typeof x.$ === "string"; }
  function fail(msg) { throw new Error(msg); }

  // ---------------------------------------------------------------- constructors
  function int(n) {
    if (isTag(n) && n.$ === "int") return n;
    if (isTag(n) && n.$ === "bool") return tag("int", n.v ? "1" : "0");
    if (typeof n === "bigint") return tag("int", n.toString());
    if (typeof n === "boolean") return tag("int", n ? "1" : "0");
    if (typeof n === "number") {
      if (!Number.isInteger(n)) fail("py.int needs a whole number, got " + n);
      if (!Number.isSafeInteger(n)) fail("py.int: " + n + " is too big for a JS number; use a BigInt (like 2n ** 70n)");
      return tag("int", String(n === 0 ? 0 : n));
    }
    if (typeof n === "string" && /^\s*[+-]?\d+\s*$/.test(n)) return tag("int", BigInt(n.trim()).toString());
    fail("py.int can't make a whole number from " + String(n));
  }
  function float(x) {
    if (isTag(x) && x.$ === "float") return x;
    if (isTag(x) && x.$ === "int") x = Number(x.v);
    if (typeof x === "bigint") x = Number(x);
    if (typeof x !== "number" || !isFinite(x)) fail("py.float needs a finite number, got " + String(x));
    return tag("float", Object.is(x, -0) ? "-0" : x);
  }
  function str(s) {
    if (typeof s === "string") return tag("str", s);
    return tag("str", text(s));
  }
  function bool(b) { return tag("bool", !!b); }
  var none = tag("none");
  function list(items) { return tag("list", Array.from(items).map(norm)); }
  function tuple(items) { return tag("tuple", Array.from(items).map(norm)); }
  function dict(entries) {
    if (!Array.isArray(entries)) fail("py.dict needs a list of [key, value] pairs (that keeps their order)");
    return tag("dict", entries.map(function (kv) { return [norm(kv[0]), norm(kv[1])]; }));
  }
  var TYPES = ["int", "float", "str", "bool", "list", "tuple", "dict", "set", "NoneType", "complex", "bytes", "range", "frozenset", "type"];
  function type(name) {
    if (TYPES.indexOf(name) < 0) fail("py.type: unknown type " + name);
    return tag("type", name);
  }

  // Any generator value -> a tagged value (checked all the way down).
  function norm(x) {
    if (x === undefined) fail("a value is undefined (a missing answer or data entry?)");
    if (x === null) return none;
    if (isTag(x)) {
      switch (x.$) {
        case "none": return none;
        case "bool": return tag("bool", !!x.v);
        case "int": return int(x.v);
        case "float": return x.v === "-0" ? x : float(x.v);
        case "str": if (typeof x.v !== "string") fail("bad str"); return x;
        case "list": case "tuple": return tag(x.$, x.v.map(norm));
        case "dict": return dict(x.v);
        case "type": return type(x.v);
        default: fail("unknown value kind " + x.$);
      }
    }
    if (typeof x === "boolean") return tag("bool", x);
    if (typeof x === "bigint") return int(x);
    if (typeof x === "number") return Number.isInteger(x) ? int(x) : float(x);
    if (typeof x === "string") return tag("str", x);
    if (Array.isArray(x)) return list(x);
    fail("can't use this value as Python: " + String(x) + " (use py.dict / py.tuple for those)");
  }

  // ---------------------------------------------------------------- repr / str
  function hex(n, width) { var h = n.toString(16); while (h.length < width) h = "0" + h; return h; }
  var NOT_PRINTABLE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{Zs}]/u;

  function quoteStr(s, prefer) {
    var q = prefer;
    var other = prefer === "'" ? '"' : "'";
    if (s.indexOf(prefer) >= 0 && s.indexOf(other) < 0) q = other;
    var out = q;
    for (var ch of s) {
      var c = ch.codePointAt(0);
      if (ch === q || ch === "\\") out += "\\" + ch;
      else if (ch === "\t") out += "\\t";
      else if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (c < 0x20 || c === 0x7f) out += "\\x" + hex(c, 2);
      else if (c < 0x7f) out += ch;
      else if (!NOT_PRINTABLE.test(ch)) out += ch;
      else if (c <= 0xff) out += "\\x" + hex(c, 2);
      else if (c <= 0xffff) out += "\\u" + hex(c, 4);
      else out += "\\U" + hex(c, 8);
    }
    return out + q;
  }

  // Python's repr() of a float: shortest digits, exponent when decpt > 16 or decpt <= -4.
  function floatRepr(x) {
    if (x === "-0") return "-0.0";
    if (x === 0) return "0.0";
    var m = /^(-?)(\d)(?:\.(\d+))?e([+-]\d+)$/.exec(x.toExponential());
    if (!m) fail("can't format the float " + x);
    var sign = m[1];
    var digits = (m[2] + (m[3] || "")).replace(/0+$/, "") || "0";
    var decpt = parseInt(m[4], 10) + 1; // value = 0.DIGITS x 10^decpt
    if (decpt > 16 || decpt <= -4) {
      var e = decpt - 1;
      var mant = digits.length > 1 ? digits[0] + "." + digits.slice(1) : digits;
      var ae = Math.abs(e);
      return sign + mant + "e" + (e < 0 ? "-" : "+") + (ae < 10 ? "0" : "") + ae;
    }
    if (decpt <= 0) return sign + "0." + "0".repeat(-decpt) + digits;
    if (decpt >= digits.length) return sign + digits + "0".repeat(decpt - digits.length) + ".0";
    return sign + digits.slice(0, decpt) + "." + digits.slice(decpt);
  }

  // asCode: a type is written as its name (int), not as repr shows it (<class 'int'>).
  function show(v, prefer, asCode) {
    v = norm(v);
    var each = function (x) { return show(x, prefer, asCode); };
    switch (v.$) {
      case "none": return "None";
      case "bool": return v.v ? "True" : "False";
      case "int": return v.v;
      case "float": return floatRepr(v.v);
      case "str": return quoteStr(v.v, prefer);
      case "type": return asCode ? (v.v === "NoneType" ? "type(None)" : v.v) : "<class '" + v.v + "'>";
      case "list": return "[" + v.v.map(each).join(", ") + "]";
      case "tuple":
        if (v.v.length === 1) return "(" + each(v.v[0]) + ",)";
        return "(" + v.v.map(each).join(", ") + ")";
      case "dict":
        return "{" + v.v.map(function (kv) { return each(kv[0]) + ": " + each(kv[1]); }).join(", ") + "}";
    }
    fail("can't show " + v.$);
  }
  /** Python repr(value). */
  function repr(v) { return show(v, "'", false); }
  /** Python str(value): text as it is, everything else as repr. */
  function text(v) { v = norm(v); return v.$ === "str" ? v.v : repr(v); }
  /** A Python source literal (double quotes preferred, as the lessons write strings). */
  function literal(v) { return show(v, '"', true); }

  // ---------------------------------------------------------------- numbers, the Python way
  function isFloatArg(x) { return isTag(x) ? x.$ === "float" : typeof x === "number" && !Number.isInteger(x); }
  function num(x) { x = norm(x); if (x.$ === "int") return BigInt(x.v); if (x.$ === "float") return x.v === "-0" ? -0 : x.v; if (x.$ === "bool") return x.v ? 1n : 0n; fail("not a number"); }
  function asFloat(x) { var n = num(x); return typeof n === "bigint" ? Number(n) : n; }
  function outInt(b) { var n = Number(b); return Number.isSafeInteger(n) ? n : b; }

  /** a // b, like Python (floors toward minus infinity). Floats if either side is a float. */
  function floordiv(a, b) {
    if (isFloatArg(a) || isFloatArg(b)) {
      var vx = asFloat(a), wx = asFloat(b);
      if (wx === 0) fail("float floor division by zero");
      var mod = vx % wx, div = (vx - mod) / wx;
      if (mod) { if ((wx < 0) !== (mod < 0)) { div -= 1.0; } }
      var fd;
      if (div) { fd = Math.floor(div); if (div - fd > 0.5) fd += 1.0; } else { fd = (vx / wx < 0 || Object.is(vx / wx, -0)) ? -0 : 0; }
      return float(fd);
    }
    var x = num(a), y = num(b);
    if (y === 0n) fail("integer division by zero");
    var q = x / y;
    if (x % y !== 0n && ((x < 0n) !== (y < 0n))) q -= 1n;
    return outInt(q);
  }
  /** a % b, like Python (the result takes the sign of b). */
  function mod(a, b) {
    if (isFloatArg(a) || isFloatArg(b)) {
      var vx = asFloat(a), wx = asFloat(b);
      if (wx === 0) fail("float modulo by zero");
      var m = vx % wx;
      if (m) { if ((wx < 0) !== (m < 0)) m += wx; } else { m = wx < 0 ? -0 : 0; }
      return float(m);
    }
    var x = num(a), y = num(b);
    if (y === 0n) fail("integer modulo by zero");
    var r = x % y;
    if (r !== 0n && ((r < 0n) !== (y < 0n))) r += y;
    return outInt(r);
  }
  /** a ** b for whole numbers (exact, any size). */
  function ipow(a, b) { var e = num(b); if (e < 0n) fail("ipow needs a power >= 0"); return outInt(num(a) ** e); }

  // Round the exact binary value of x to nd decimals, ties to even (Python's round() and format()).
  function roundDigits(x, nd) {
    var neg = x < 0 || Object.is(x, -0);
    var s = Math.abs(x).toFixed(100);
    if (s.indexOf("e") >= 0) return { neg: neg, intPart: BigInt(Math.abs(x)).toString(), frac: "0".repeat(Math.max(nd, 0)) };
    var dot = s.indexOf(".");
    var digits = s.slice(0, dot) + s.slice(dot + 1);
    var point = dot; // digits before the decimal point
    var keep = point + nd; // how many digits to keep
    if (keep < 0) return { neg: neg, intPart: "0", frac: "" };
    var kept = digits.slice(0, keep) || "0";
    var rest = digits.slice(keep);
    var up = false;
    if (rest.length && rest[0] > "5") up = true;
    else if (rest.length && rest[0] === "5") {
      if (/[1-9]/.test(rest.slice(1))) up = true;
      else up = parseInt(kept[kept.length - 1], 10) % 2 === 1; // a true tie: round to even
    }
    var n = BigInt(kept) + (up ? 1n : 0n);
    if (nd >= 0) {
      var ns = n.toString();
      while (ns.length <= nd) ns = "0" + ns;
      return { neg: neg, intPart: ns.slice(0, ns.length - nd), frac: ns.slice(ns.length - nd) };
    }
    return { neg: neg, intPart: (n * 10n ** BigInt(-nd)).toString(), frac: "" };
  }
  /** Python round(x) (a whole number) or round(x, nd) (same type as x). */
  function round(x, nd) {
    if (!isFloatArg(x)) {
      var b = num(x);
      if (nd === undefined || nd >= 0) return outInt(b);
      var p = 10n ** BigInt(-nd), q = b / p, r = b % p;
      if (r < 0n) { r += p; q -= 1n; }
      var twice = r * 2n;
      if (twice > p || (twice === p && q % 2n !== 0n)) q += 1n;
      return outInt(q * p);
    }
    var v = asFloat(x);
    var r2 = roundDigits(v, nd === undefined ? 0 : nd);
    var dec = (r2.neg ? "-" : "") + r2.intPart + (r2.frac ? "." + r2.frac : "");
    if (nd === undefined) return outInt(BigInt((r2.neg && /^0*$/.test(r2.intPart)) ? "0" : (r2.neg ? "-" : "") + r2.intPart));
    return float(Number(dec));
  }
  /** Python f"{x:.{nd}f}" as text. */
  function fixed(x, nd) {
    var v = asFloat(x);
    var r = roundDigits(v, nd);
    return (r.neg ? "-" : "") + r.intPart + (nd > 0 ? "." + r.frac : "");
  }

  // ---------------------------------------------------------------- text, the Python way
  var CASED = /[\p{Lu}\p{Ll}\p{Lt}]/u;
  function chars(s) { return Array.from(s); }
  function len(x) { x = norm(x); if (x.$ === "str") return chars(x.v).length; if (x.$ === "list" || x.$ === "tuple" || x.$ === "dict") return x.v.length; fail("len() of " + x.$); }
  function title(s) {
    var out = "", prev = false;
    for (var ch of s) {
      if (CASED.test(ch)) { out += prev ? ch.toLowerCase() : ch.toUpperCase(); prev = true; }
      else { out += ch; prev = false; }
    }
    return out;
  }
  function capitalize(s) { var c = chars(s); if (!c.length) return ""; return c[0].toUpperCase() + c.slice(1).join("").toLowerCase(); }
  function swapcase(s) { var out = ""; for (var ch of s) { var u = ch.toUpperCase(), l = ch.toLowerCase(); out += ch === u ? l : u; } return out; }
  function center(s, width, fill) {
    fill = fill === undefined ? " " : fill;
    var n = chars(s).length; if (width <= n) return s;
    var marg = width - n, left = Math.floor(marg / 2) + (marg & width & 1);
    return fill.repeat(left) + s + fill.repeat(marg - left);
  }
  function ljust(s, width, fill) { fill = fill === undefined ? " " : fill; var n = chars(s).length; return n >= width ? s : s + fill.repeat(width - n); }
  function rjust(s, width, fill) { fill = fill === undefined ? " " : fill; var n = chars(s).length; return n >= width ? s : fill.repeat(width - n) + s; }
  function zfill(s, width) {
    var n = chars(s).length; if (n >= width) return s;
    var sign = (s[0] === "+" || s[0] === "-") ? s[0] : "";
    return sign + "0".repeat(width - n) + s.slice(sign.length);
  }
  var WS = " \t\n\r\x0b\x0c\x1c\x1d\x1e\x1f\x85\xa0                　";
  function stripSet(s, set, left, right) {
    var c = chars(s), a = 0, b = c.length;
    if (left) while (a < b && set.indexOf(c[a]) >= 0) a++;
    if (right) while (b > a && set.indexOf(c[b - 1]) >= 0) b--;
    return c.slice(a, b).join("");
  }
  function strip(s, set) { return stripSet(s, set === undefined ? WS : set, true, true); }
  function lstrip(s, set) { return stripSet(s, set === undefined ? WS : set, true, false); }
  function rstrip(s, set) { return stripSet(s, set === undefined ? WS : set, false, true); }
  function split(s, sep, maxsplit) {
    if (maxsplit === undefined) maxsplit = -1;
    if (sep === undefined || sep === null) {
      // Split on runs of whitespace. Once maxsplit is reached, the rest (trailing spaces included) is the last part.
      var c = chars(s), n = c.length, i = 0, parts = [];
      var ws = function (ch) { return WS.indexOf(ch) >= 0; };
      for (;;) {
        while (i < n && ws(c[i])) i++;
        if (i >= n) break;
        if (maxsplit >= 0 && parts.length === maxsplit) { parts.push(c.slice(i).join("")); break; }
        var j = i;
        while (j < n && !ws(c[j])) j++;
        parts.push(c.slice(i, j).join(""));
        i = j;
      }
      return parts;
    }
    if (sep === "") fail("empty separator");
    var out = [], rest = s;
    while (maxsplit < 0 || out.length < maxsplit) {
      var at = rest.indexOf(sep);
      if (at < 0) break;
      out.push(rest.slice(0, at)); rest = rest.slice(at + sep.length);
    }
    out.push(rest);
    return out;
  }
  function count(s, sub) {
    if (sub === "") return chars(s).length + 1;
    var n = 0, at = 0;
    while ((at = s.indexOf(sub, at)) >= 0) { n++; at += sub.length; }
    return n;
  }
  function replace(s, old, neu, times) {
    if (old === "") {
      var cs = chars(s), out0 = "", limit = (times === undefined || times < 0) ? cs.length + 1 : times;
      for (var k = 0; k <= cs.length; k++) { if (k < limit) out0 += neu; if (k < cs.length) out0 += cs[k]; }
      return out0;
    }
    if (times === undefined || times < 0) return s.split(old).join(neu);
    var out = s, done = 0, at = 0;
    while (done < times) { var i = out.indexOf(old, at); if (i < 0) break; out = out.slice(0, i) + neu + out.slice(i + old.length); at = i + neu.length; done++; }
    return out;
  }

  // Python slicing: seq[start:stop:step] on text (by character) or arrays. Pass null for a blank.
  function slice(seq, start, stop, step) {
    var isText = typeof seq === "string";
    var a = isText ? chars(seq) : seq.slice();
    var n = a.length;
    step = (step === undefined || step === null) ? 1 : step;
    if (step === 0) fail("slice step cannot be zero");
    function fix(i, dflt, lo, hi) {
      if (i === undefined || i === null) return dflt;
      if (i < 0) { i += n; if (i < lo) i = lo; }
      else if (i > hi) i = hi;
      return i;
    }
    var out = [];
    if (step > 0) { var s1 = fix(start, 0, 0, n), e1 = fix(stop, n, 0, n); for (var i = s1; i < e1; i += step) out.push(a[i]); }
    else { var s2 = fix(start, n - 1, -1, n - 1), e2 = fix(stop, -1, -1, n - 1); for (var j = s2; j > e2; j += step) out.push(a[j]); }
    return isText ? out.join("") : out;
  }
  /** seq[i] with Python's negative indexes. */
  function at(seq, i) { var a = typeof seq === "string" ? chars(seq) : seq; if (i < 0) i += a.length; if (i < 0 || i >= a.length) fail("index out of range"); return a[i]; }

  return {
    int: int, float: float, str: str, bool: bool, none: none, list: list, tuple: tuple, dict: dict, type: type,
    norm: norm, repr: repr, text: text, literal: literal,
    floordiv: floordiv, mod: mod, ipow: ipow, round: round, fixed: fixed,
    len: len, title: title, capitalize: capitalize, swapcase: swapcase, center: center, ljust: ljust, rjust: rjust,
    zfill: zfill, strip: strip, lstrip: lstrip, rstrip: rstrip, split: split, count: count, replace: replace,
    slice: slice, at: at,
  };
})();

// A seeded random generator (sfc32): the same 4 seed words always give the same numbers, on any machine.
function __makeRng(a, b, c, d) {
  a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
  function next() {
    var t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return t >>> 0;
  }
  for (var i = 0; i < 12; i++) next();
  function below(n) { // 0 <= x < n, without bias
    if (!(n > 0) || n > 4294967296 || !Number.isInteger(n)) throw new Error("rng: bad range");
    var limit = 4294967296 - (4294967296 % n);
    for (;;) { var x = next(); if (x < limit) return x % n; }
  }
  var rng = {
    /** a whole number from lo to hi, both included */
    int: function (lo, hi) { if (hi < lo) throw new Error("rng.int: hi < lo"); return lo + below(hi - lo + 1); },
    /** a number from 0 up to (not including) 1 */
    random: function () { return (next() * 4294967296 + next()) / 18446744073709551616; },
    /** true with probability p (default one half) */
    chance: function (p) { return rng.random() < (p === undefined ? 0.5 : p); },
    /** one item of a list */
    choice: function (items) { if (!items.length) throw new Error("rng.choice: empty list"); return items[below(items.length)]; },
    /** a shuffled copy of a list */
    shuffle: function (items) { var a = items.slice(); for (var i = a.length - 1; i > 0; i--) { var j = below(i + 1); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; },
    /** k different items of a list, in random order */
    sample: function (items, k) { if (k > items.length) throw new Error("rng.sample: k too big"); return rng.shuffle(items).slice(0, k); },
    /** a text of n random digits (the first is never 0) */
    digits: function (n) { var s = String(1 + below(9)); for (var i = 1; i < n; i++) s += String(below(10)); return s; },
  };
  return rng;
}

// Turns a generator's result into plain tagged data, and checks its shape.
function __normResult(r) {
  if (!r || typeof r !== "object") throw new Error("make() must return { data, answers, locks? }");
  function names(o, what) {
    if (!o || typeof o !== "object" || Array.isArray(o)) throw new Error("make(): " + what + " must be an object of name: value");
    var out = {};
    Object.keys(o).forEach(function (k) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw new Error("make(): bad " + what + " name " + k);
      try { out[k] = __py.norm(o[k]); } catch (e) { throw new Error("make(): " + what + "." + k + ": " + e.message); }
    });
    return out;
  }
  var data = names(r.data || {}, "data");
  var answers = names(r.answers, "answers");
  if (!Object.keys(answers).length) throw new Error("make(): answers is empty");
  var locks = null;
  if (r.locks !== undefined && r.locks !== null) {
    if (!Array.isArray(r.locks)) throw new Error("make(): locks must be a list (one Python tuple per lock)");
    locks = r.locks.map(function (t, i) { try { return __py.norm(t); } catch (e) { throw new Error("make(): locks[" + i + "]: " + e.message); } });
  }
  return { data: data, answers: answers, locks: locks };
}
`;
