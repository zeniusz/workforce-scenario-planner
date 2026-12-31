"""Shared by the browser tests: serves the project and opens an installed browser."""
import threading
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import Error, sync_playwright

ROOT = Path(__file__).resolve().parent.parent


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
        try:
            yield b
        finally:
            b.close()
