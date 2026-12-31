"""Shared by the browser tests: serves the project and opens an installed browser."""
import hashlib
import mimetypes
import os
import re
import tempfile
import threading
import urllib.request
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

ROOT = Path(__file__).resolve().parent.parent


# The AI library and model (about 23 MB) are downloaded once and then read from here
KEPT = Path(tempfile.gettempdir()) / "workforce-planner-model"
OUTSIDE = re.compile(r"^https://(cdn\.jsdelivr\.net|huggingface\.co)/")


def keep(url):
    file = KEPT / hashlib.sha1(url.encode()).hexdigest()
    if not file.exists():
        KEPT.mkdir(exist_ok=True)
        with urllib.request.urlopen(url, timeout=90) as answer:
            body, kind = answer.read(), answer.headers.get("content-type", "")
        part = file.with_suffix(f".{os.getpid()}-{threading.get_ident()}")
        part.write_bytes(kind.encode() + b"\n" + body)
        os.replace(part, file)
    kind, _, body = file.read_bytes().partition(b"\n")
    return kind.decode() or mimetypes.guess_type(url)[0] or "application/octet-stream", body


def answer_from_copy(route):
    try:
        kind, body = keep(route.request.url)
    except OSError:
        return route.continue_()
    route.fulfill(status=200, body=body, headers={"content-type": kind, "access-control-allow-origin": "*"})


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


@contextmanager
def serve():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/"
    finally:
        server.shutdown()


@contextmanager
def browser():
    """Use Playwright's own browser if present, otherwise Chrome or Edge."""
    with sync_playwright() as p:
        for channel in (None, "chrome", "msedge"):
            try:
                b = p.chromium.launch(channel=channel)
                break
            except Error:
                continue
        else:
            raise SystemExit("No browser found. Run: python -m playwright install chromium")
        open_page = b.new_page

        def new_page(**options):
            page = open_page(**options)
            page.context.route(OUTSIDE, answer_from_copy)
            return page

        b.new_page = new_page
        try:
            yield b
        finally:
            b.close()
