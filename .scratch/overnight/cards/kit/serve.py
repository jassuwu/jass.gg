"""Serve the repo and take the picture.

    python3 .scratch/overnight/cards/kit/serve.py 4493

Static files from the repo root, so a card page can use the site's own fonts
straight from `src/fonts` and `resume/fonts`. One extra door: a card page that
finishes drawing can `fetch("/shot/<name>.png", { method: "POST", body: blob })`
and the exact pixels of its canvas land in `.scratch/overnight/cards/shots/`.
The browser's own screenshot comes back rescaled, and an og:image has to be
1200x630 on the nose.
"""

import re
import sys
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
SHOTS = Path(__file__).resolve().parents[1] / "shots"


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("cache-control", "no-store")
        super().end_headers()

    def log_message(self, *args):
        pass

    def do_POST(self):
        name = self.path.removeprefix("/shot/")
        if not re.fullmatch(r"[a-z0-9-]+\.png", name):
            self.send_error(400)
            return
        SHOTS.mkdir(exist_ok=True)
        body = self.rfile.read(int(self.headers["content-length"]))
        (SHOTS / name).write_bytes(body)
        self.send_response(204)
        self.end_headers()


port = int(sys.argv[1]) if len(sys.argv) > 1 else 4493
ThreadingHTTPServer(("127.0.0.1", port), partial(Handler, directory=ROOT)).serve_forever()
