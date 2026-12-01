"""
Trotuar data editor - tiny local server (standard library only).

    py editor/server.py            # opens http://localhost:8765
    py editor/server.py --port 9000 --no-browser

Serves the browser app from editor/web and lets it read/write JSON files
inside the game's data/ directory. Files are written exactly as the browser
sends them (the browser does minimal, format-preserving edits), a backup of the
previous version is kept in editor/.backups and a save is refused if the file
changed on disk since it was loaded.
"""
import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

EDITOR_DIR = Path(__file__).resolve().parent
GAME_DIR = EDITOR_DIR.parent
DATA_DIR = GAME_DIR / "data"
WEB_DIR = EDITOR_DIR / "web"
BACKUP_DIR = EDITOR_DIR / ".backups"
KEEP_BACKUPS = 30
BOM = b"\xef\xbb\xbf"

# Loads the file using the game's own classes, the same way Game.demo() does,
# plus a to_dict() round-trip. Runs in a subprocess so game imports cannot
# affect the server.
GAME_CHECK = r'''
import sys, json, copy, types, traceback
sys.path.insert(0, sys.argv[1])
for name in ("colorama", "keyboard", "msvcrt"):
    try:
        __import__(name)
    except ImportError:
        class _Dummy:
            def __getattr__(self, n): return self
            def __call__(self, *a, **k): return self
            def __str__(self): return ""
        m = types.ModuleType(name)
        m.__getattr__ = lambda n: _Dummy()
        sys.modules[name] = m
out = {"ok": True, "steps": []}
def step(name, fn):
    try:
        fn()
        out["steps"].append({"name": name, "ok": True})
        return True
    except Exception as e:
        out["ok"] = False
        out["steps"].append({"name": name, "ok": False, "error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc()})
        return False
with open(sys.argv[2], encoding="utf-8") as f:
    data = json.load(f)
from player import Player
from world import World
from gametime import GameTime
from quest import Quest
st = {}
ok = step("Player.from_dict", lambda: st.__setitem__("player", Player.from_dict(copy.deepcopy(data["player"]))))
ok = step("World.from_dict", lambda: st.__setitem__("world", World.from_dict(copy.deepcopy(data["world"])))) and ok
step("GameTime.from_dict", lambda: GameTime.from_dict(copy.deepcopy(data["time"])))
step("Quest.from_dict", lambda: [Quest.from_dict(q) for q in copy.deepcopy(data["quests"])])
step("milestones present", lambda: data["milestones"].items())
if "world" in st and "player" in st:
    def positions():
        loc = st["world"].locations[0]
        st["player"].current_location = loc
        if st["player"].my_square is None:
            raise ValueError(f"player stands on a non-existent square ({st['player'].x},{st['player'].y},{st['player'].z})")
    step("player position", positions)
    step("World.to_dict (save game)", lambda: json.dumps(st["world"].to_dict(), ensure_ascii=False))
    step("Player.to_dict (save game)", lambda: json.dumps(st["player"].to_dict(), ensure_ascii=False))
print(json.dumps(out, ensure_ascii=False))
'''


def sha(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def resolve_data_path(rel: str) -> Path:
    p = (GAME_DIR / rel).resolve()
    if DATA_DIR.resolve() not in p.parents or p.suffix.lower() != ".json":
        raise PermissionError("Only .json files inside data/ can be opened")
    return p


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(WEB_DIR), **kw)

    def log_message(self, fmt, *args):
        if "/api/" in (args[0] if args else ""):
            sys.stderr.write("  " + (fmt % args) + "\n")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    # ------------------------------------------------------------ helpers
    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_body(self) -> bytes:
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n)

    def query(self):
        return {k: v[0] for k, v in parse_qs(urlparse(self.path).query).items()}

    # ------------------------------------------------------------ routes
    def do_GET(self):
        route = urlparse(self.path).path
        try:
            if route == "/api/files":
                files = sorted(str(p.relative_to(GAME_DIR)).replace("\\", "/") for p in DATA_DIR.rglob("*.json"))
                return self.send_json({"files": files})
            if route == "/api/file":
                p = resolve_data_path(self.query()["path"])
                raw = p.read_bytes()
                text = raw[len(BOM):] if raw.startswith(BOM) else raw
                return self.send_json({"path": self.query()["path"], "text": text.decode("utf-8"), "hash": sha(raw)})
        except Exception as e:  # noqa: BLE001
            return self.send_json({"error": f"{type(e).__name__}: {e}"}, 400)
        return super().do_GET()

    def do_POST(self):
        route = urlparse(self.path).path
        try:
            if route == "/api/save":
                req = json.loads(self.read_body())
                p = resolve_data_path(req["path"])
                current = p.read_bytes() if p.exists() else b""
                if p.exists() and sha(current) != req.get("baseHash"):
                    return self.send_json({"error": "File was changed on disk since it was loaded. Reload it first (your unsaved edits would otherwise overwrite those changes)."}, 409)
                new = req["text"].encode("utf-8")
                if current.startswith(BOM):
                    new = BOM + new
                json.loads(new.decode("utf-8-sig"))  # never write invalid JSON
                if p.exists():
                    BACKUP_DIR.mkdir(exist_ok=True)
                    stamp = time.strftime("%Y%m%d-%H%M%S")
                    shutil.copy2(p, BACKUP_DIR / f"{p.stem}.{stamp}{p.suffix}")
                    backups = sorted(BACKUP_DIR.glob(f"{p.stem}.*{p.suffix}"))
                    for old in backups[:-KEEP_BACKUPS]:
                        old.unlink()
                fd, tmp = tempfile.mkstemp(dir=p.parent, suffix=".tmp")
                with os.fdopen(fd, "wb") as f:
                    f.write(new)
                os.replace(tmp, p)
                return self.send_json({"ok": True, "hash": sha(new)})
            if route == "/api/gamecheck":
                req = json.loads(self.read_body())
                fd, tmp = tempfile.mkstemp(suffix=".json")
                with os.fdopen(fd, "wb") as f:
                    f.write(req["text"].encode("utf-8"))
                try:
                    r = subprocess.run([sys.executable, "-c", GAME_CHECK, str(GAME_DIR), tmp],
                                       cwd=str(GAME_DIR), capture_output=True, timeout=60,
                                       env={**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONDONTWRITEBYTECODE": "1"})
                finally:
                    os.unlink(tmp)
                out = r.stdout.decode("utf-8", "replace").strip().splitlines()
                try:
                    return self.send_json(json.loads(out[-1]))
                except Exception:  # noqa: BLE001
                    return self.send_json({"ok": False, "steps": [{"name": "start game code", "ok": False,
                                           "error": "Could not import game modules", "trace": r.stderr.decode("utf-8", "replace")}]})
        except Exception as e:  # noqa: BLE001
            return self.send_json({"error": f"{type(e).__name__}: {e}"}, 400)
        self.send_json({"error": "not found"}, 404)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--no-browser", action="store_true")
    args = ap.parse_args()
    srv = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    url = f"http://localhost:{args.port}/"
    print(f"Trotuar editor running at {url}  (Ctrl+C to stop)")
    if not args.no_browser:
        webbrowser.open(url)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
