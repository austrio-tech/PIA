// Debrief codes: how a student proves a mission is done.
//
// Every lesson download is stamped with the student's agent ID: the site adds
// a conftest.py (a pytest plugin file) to the zip. When every test in
// test_main.py passes, pytest prints a short code computed from the agent ID
// and the mission. The student types it on the portal, and the server
// recomputes it here. A code only works for the agent it was issued to, so
// codes can't be swapped between students.
//
// The Python in conftestFor() and debriefCode() below MUST compute the same
// code. scripts/check-debrief.mjs checks that they agree.

import { createHash } from "node:crypto";

const CODE_VERSION = "1";
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"; // RFC 4648, as Python's base64.b32encode

function base32(bytes: Uint8Array): string {
  let out = "";
  let value = 0;
  let bits = 0;
  for (const b of bytes) {
    value = ((value << 8) | b) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}

/** The code a student's pytest run prints, e.g. "K7QM-2XRA". */
export function debriefCode(agentId: string, slug: string): string {
  const raw = `PIA-DEBRIEF|${CODE_VERSION}|${agentId}|${slug}`;
  const b = base32(createHash("sha256").update(raw, "utf8").digest()).slice(0, 8);
  return `${b.slice(0, 4)}-${b.slice(4)}`;
}

/** Forgiving comparison form: case, dashes, spaces and look-alike digits don't matter. */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/0/g, "O")
    .replace(/1/g, "I")
    .replace(/8/g, "B")
    .replace(/[^A-Z2-7]/g, "");
}

export function codesMatch(expected: string, typed: string): boolean {
  const a = normalizeCode(expected);
  const b = normalizeCode(typed);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Short fingerprint of a file, ignoring Windows vs Unix line endings. */
export function seal(data: Uint8Array): string {
  const text = Buffer.from(data).toString("latin1").replace(/\r\n/g, "\n");
  return createHash("sha256").update(Buffer.from(text, "latin1")).digest("hex").slice(0, 16);
}

const safe = (s: string) => s.replace(/[^A-Za-z0-9 _.-]/g, "");

/** The conftest.py added to every download. ASCII only (Windows consoles). */
export function conftestFor(opts: {
  agentId: string;
  codename: string;
  slug: string;
  number: number;
  seals: Record<string, string>;
}): string {
  const agent = safe(opts.agentId);
  const slug = safe(opts.slug);
  const codename = safe(opts.codename);
  const nn = String(opts.number).padStart(2, "0");
  const seals = Object.entries(opts.seals)
    .map(([name, digest]) => `    "${safe(name)}": "${safe(digest)}",`)
    .join("\n");

  return `# =====================================================================
#   PYTHON INTELLIGENCE AGENCY  ::  FIELD KIT
#   Issued to agent ${agent} (${codename}) for mission ${nn}.
# =====================================================================
#
#   pytest loads this file by itself. When EVERY test in test_main.py
#   passes, your DEBRIEF CODE appears at the bottom of the test report.
#   Type it into the Agency portal to log the mission.
#
#   No need to edit this file: your work happens in main.py.
# =====================================================================

import ast
import base64
import hashlib
import os

_AGENT = "${agent}"
_MISSION = "${slug}"
_NUMBER = "${nn}"
_ISSUED = {
${seals}
}
_HERE = os.path.dirname(os.path.abspath(__file__))


def _print_of(name):
    try:
        with open(os.path.join(_HERE, name), "rb") as handle:
            data = handle.read()
    except OSError:
        return None
    return hashlib.sha256(data.replace(b"\\r\\n", b"\\n")).hexdigest()[:16]


def _roster():
    try:
        with open(os.path.join(_HERE, "test_main.py"), encoding="utf-8") as handle:
            tree = ast.parse(handle.read())
    except (OSError, SyntaxError, ValueError):
        return set()
    return {
        node.name
        for node in tree.body
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        and node.name.startswith("test")
    }


def _tag():
    raw = "PIA-DEBRIEF|${CODE_VERSION}|%s|%s" % (_AGENT, _MISSION)
    digest = hashlib.sha256(raw.encode("utf-8")).digest()
    letters = base64.b32encode(digest).decode("ascii")[:8]
    return letters[:4] + "-" + letters[4:]


def pytest_terminal_summary(terminalreporter, exitstatus, config):
    try:
        stats = terminalreporter.stats
        passed_reports = [
            r for r in stats.get("passed", []) if getattr(r, "when", "call") == "call"
        ]
        passed_names = set()
        for report in passed_reports:
            parts = report.nodeid.replace("\\\\", "/").split("::")
            if parts[0].endswith("test_main.py"):
                passed_names.add(parts[-1].split("[")[0])
        trouble = sum(
            len(stats.get(kind, []))
            for kind in ("failed", "error", "skipped", "xfailed", "xpassed", "deselected")
        )
        total = len(passed_reports) + sum(
            len(stats.get(kind, [])) for kind in ("failed", "error", "skipped")
        )
        needed = _roster()
        changed = [name for name, digest in _ISSUED.items() if _print_of(name) != digest]

        tr = terminalreporter
        tr.write_sep("=", "PIA DEBRIEF", yellow=True)
        if changed:
            tr.write_line("  " + " and ".join(changed) + " changed since you downloaded it.")
            tr.write_line("  The debrief code is only issued for the original files.")
            tr.write_line("  Download the mission again from the portal, copy your main.py")
            tr.write_line("  into the fresh folder, and run the tests again.")
        elif needed and trouble == 0 and needed <= passed_names:
            tr.write_line("  MISSION %s COMPLETE. Every test passed." % _NUMBER, green=True, bold=True)
            tr.write_line("")
            tr.write_line("  Agent %s, your DEBRIEF CODE is:" % _AGENT)
            tr.write_line("")
            tr.write_line("        " + _tag(), green=True, bold=True)
            tr.write_line("")
            tr.write_line("  Type it into the Agency portal to log the mission.")
        else:
            tr.write_line(
                "  DEBRIEF CODE: locked (%d of %d tests pass)." % (len(passed_reports), total)
            )
            tr.write_line("  Run all the tests (python -m pytest -v) and make every one pass.")
    except Exception:  # never break the student's test run
        pass
`;
}
