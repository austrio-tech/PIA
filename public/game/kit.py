# Runs a mission inside the browser (python-worker.mjs loads this). The mission's own files are used unchanged.
import contextlib
import importlib
import io
import json
import os
import re
import runpy
import sys
import threading
import time

import page  # from python-worker.mjs: page.limit(seconds) asks the page to interrupt Python after that long

HOME = "/mission"
MINE = ("main", "mission_control", "test_main", "conftest")


class StopwatchThread:
    """Browsers have no threads. Missions use one only as a stopwatch ("run this, give up after N seconds"), so this
    stand-in runs the job on the spot, and the page interrupts it when the time is up."""

    def __init__(self, group=None, target=None, name=None, args=(), kwargs=None, *, daemon=None):
        self._target, self._args, self._kwargs = target, args, kwargs or {}
        self._late = self._ran = False
        self.ident, self.daemon, self.name = 1, daemon, name

    def start(self):
        pass

    def is_alive(self):
        return self._late

    def join(self, timeout=None):
        if self._ran:
            return
        self._ran = True
        cells = [c.cell_contents for c in (self._target.__closure__ or ()) if isinstance(c.cell_contents, (dict, list))]
        boxes = [(box, box.copy()) for box in cells]
        end = time.perf_counter() + (timeout or 60)
        page.limit(timeout or 60)
        try:
            self._target(*self._args, **self._kwargs)
        except KeyboardInterrupt:
            pass
        finally:
            page.limit(0)
        if time.perf_counter() >= end:
            self._late = True
            for now, old in boxes:
                now.clear()
                (now.update if isinstance(now, dict) else now.extend)(old)


threading.Thread = StopwatchThread


def _fresh():
    for name in MINE:
        sys.modules.pop(name, None)
    importlib.invalidate_caches()


def setup(files):
    os.makedirs(HOME, exist_ok=True)
    for name, text in json.loads(files).items():
        with open(os.path.join(HOME, name), "w", encoding="utf-8", newline="\n") as handle:
            handle.write(text)
    os.chdir(HOME)
    if HOME not in sys.path:
        sys.path.insert(0, HOME)
    sys.dont_write_bytecode = True


def _save(main):
    with open(os.path.join(HOME, "main.py"), "w", encoding="utf-8", newline="\n") as handle:
        handle.write(main)


class _Watch:
    def __init__(self):
        self.tests = []

    def pytest_runtest_logreport(self, report):
        if report.when == "call" or report.outcome != "passed":
            why = report.longrepr
            text = why[2] if isinstance(why, tuple) else str(why or "")
            self.tests.append({"name": report.nodeid.split("::")[-1], "outcome": report.outcome, "message": text})


def _plain(names):
    """The student's own values, as text, for their card and the dashboards."""
    out = {}
    for name, value in names.items():
        if name.startswith("_") or not isinstance(value, (bool, int, float, complex, str)):
            continue
        try:
            out[name] = str(value)[:60]
        except ValueError:  # a number with thousands of digits
            pass
    return out


def check(main):
    """What `python -m pytest -v` says, test by test, plus anything the student's own print() calls showed."""
    import pytest

    _save(main)
    _fresh()
    os.environ.update(VAULT_FAST="1", NO_COLOR="1")
    said, report, watch, stopped, facts = io.StringIO(), io.StringIO(), _Watch(), False, {}
    try:
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(io.StringIO()):
            try:
                facts = _plain(runpy.run_path("main.py", run_name="main"))
            except (Exception, SystemExit):
                pass  # test_00 explains it kindly
        with contextlib.redirect_stdout(report), contextlib.redirect_stderr(report):
            pytest.main(["-q", "-p", "no:cacheprovider", "-rN", "--color=no", "--capture=sys"], plugins=[watch])
    except KeyboardInterrupt:
        stopped = True
    if "KeyboardInterrupt" in report.getvalue():
        stopped = True
    _fresh()
    code = re.search(r"^\s{8}([A-Z2-7]{4}-[A-Z2-7]{4})\s*$", report.getvalue(), re.M)
    return json.dumps({
        "tests": watch.tests, "printed": said.getvalue()[:4000], "stopped": stopped, "code": code and code[1], "facts": facts,
    })


def program(code):
    """A small program that isn't main.py (the ones inside the cameras): what it leaves behind, or the error it stopped with."""
    out, said = {"values": {}, "error": "", "stopped": False, "printed": ""}, io.StringIO()
    names = {"__name__": "camera"}
    try:
        with contextlib.redirect_stdout(said), contextlib.redirect_stderr(io.StringIO()):
            exec(compile(code, "camera.py", "exec"), names)
    except KeyboardInterrupt:
        out["stopped"] = True
    except SyntaxError as e:
        out["error"] = f"Line {e.lineno}: {type(e).__name__}: {e.msg}"
    except (Exception, SystemExit) as e:
        at = e.__traceback__
        while at.tb_next and at.tb_next.tb_frame.f_code.co_filename == "camera.py":
            at = at.tb_next
        line = f"Line {at.tb_next.tb_lineno}: " if at.tb_next else f"Line {at.tb_lineno}: " if at.tb_frame.f_code.co_filename == "camera.py" else ""
        out["error"] = f"{line}{type(e).__name__}: {e}"[:300]
    for name, value in names.items():
        if not name.startswith("_") and isinstance(value, (bool, int, float, complex, str, type(...))):
            out["values"][name] = {"type": type(value).__name__, "text": str(value)[:200]}
    out["printed"] = said.getvalue()[:2000]
    return json.dumps(out)


def ending(main):
    """`python main.py`, for real. The game shows the result as film and dashboards, so what it needs is the student's
    values and what the mission's own engine makes of them: the unsealed picture, or what every station says."""
    _save(main)
    _fresh()
    os.environ.update(VAULT_FAST="1", NO_COLOR="1")
    out = {"facts": {}, "picture": [], "poll": []}
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            names = runpy.run_path("main.py", run_name="__main__")
            out["facts"] = _plain(names)
            engine = importlib.import_module("mission_control")
            if hasattr(engine, "decode"):
                locks, screen = engine.decode(names)
                out["picture"] = [text for text, clear in screen] if all(locks) else []
            if hasattr(engine, "poll"):
                out["poll"] = [{"name": code, "go": state == "GO", "note": short} for code, state, short, _ in engine.poll(names)]
    except (Exception, KeyboardInterrupt, SystemExit):
        pass
    finally:
        _fresh()
    return json.dumps(out)
