#!/usr/bin/env python3
"""Service worker test: once opened, the app still starts when the network is down, failing or very
slow, and a new version shows up as soon as the network answers.

Drives headless Chrome over the DevTools pipe and serves the repo from a small local server whose
behaviour each step switches. Standard library only. Usually run through tests/run.sh.
"""
import http.server
import json
import mimetypes
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get("CHROME") or "google-chrome"
MODE = {"now": "normal"}  # normal | down | error | slow | v2
SLOW_SECONDS = 12
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("text/javascript", ".js")


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, *args):
        pass

    def do_GET(self):
        mode = MODE["now"]
        if mode == "down":  # hang up without an answer: a network error for the browser
            self.close_connection = True
            return
        if mode == "error":
            self.send_response(503)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"Service Unavailable")
            return
        if mode == "slow":
            time.sleep(SLOW_SECONDS)
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        if path.endswith("/"):
            path += "index.html"
        full = os.path.realpath(os.path.join(ROOT, path.lstrip("/")))
        if not full.startswith(ROOT + os.sep) or not os.path.isfile(full):
            self.send_response(404)
            self.end_headers()
            return
        with open(full, "rb") as f:
            body = f.read()
        if mode == "v2" and full.endswith("index.html"):
            body = body.replace(b"</head>", b'<meta name="x-version" content="2"></head>', 1)
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
        self.send_header("Cache-Control", "no-store")  # only the service worker may keep copies
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        try:
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass


class Chrome:
    """Minimal DevTools-protocol client over --remote-debugging-pipe (fds 3 and 4)."""

    def __init__(self, profile):
        to_chrome_r, self.w = os.pipe()
        self.r, from_chrome_w = os.pipe()

        def fds():
            os.dup2(to_chrome_r, 3)
            os.dup2(from_chrome_w, 4)

        self.proc = subprocess.Popen(
            [CHROME, "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--user-data-dir=" + profile, "--remote-debugging-pipe", "about:blank"],
            preexec_fn=fds, pass_fds=(3, 4), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(to_chrome_r)
        os.close(from_chrome_w)
        self.buf = b""
        self.seq = 0
        self.events = []

    def _read(self, timeout):
        deadline = time.time() + timeout
        while b"\0" not in self.buf:
            if time.time() > deadline:
                raise TimeoutError("no answer from Chrome")
            chunk = os.read(self.r, 65536)
            if not chunk:
                raise EOFError("Chrome went away")
            self.buf += chunk
        raw, self.buf = self.buf.split(b"\0", 1)
        return json.loads(raw)

    def send(self, method, params=None, session=None, timeout=60):
        self.seq += 1
        msg = {"id": self.seq, "method": method, "params": params or {}}
        if session:
            msg["sessionId"] = session
        os.write(self.w, json.dumps(msg).encode() + b"\0")
        while True:
            m = self._read(timeout)
            if m.get("id") == self.seq:
                if "error" in m:
                    raise RuntimeError(f"{method}: {m['error']}")
                return m.get("result", {})
            self.events.append(m)

    def close(self):
        try:
            self.send("Browser.close", timeout=5)
        except Exception:
            pass
        try:
            self.proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.proc.kill()


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:%d" % server.server_address[1]

    results = []

    def check(name, ok, detail=""):
        results.append(ok)
        print(("ok   " if ok else "FAIL ") + name + ("" if ok else "\n       " + detail))

    with tempfile.TemporaryDirectory(prefix="sw-test-") as profile:
        chrome = Chrome(profile)
        try:
            target = chrome.send("Target.createTarget", {"url": "about:blank"})["targetId"]
            s = chrome.send("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
            chrome.send("Runtime.enable", session=s)

            def js(expr):
                r = chrome.send("Runtime.evaluate", {"expression": expr, "awaitPromise": True,
                                                     "returnByValue": True}, session=s)
                return None if "exceptionDetails" in r else r["result"].get("value")

            def visit(path, limit=30):
                """Navigate and wait for the app to be ready; returns seconds taken (None if it never was)."""
                t0 = time.time()
                chrome.send("Page.navigate", {"url": base + path}, session=s, timeout=limit + 5)
                while time.time() - t0 < limit:
                    if js("!!document.body && document.body.classList.contains('ready')"):
                        return time.time() - t0
                    time.sleep(0.1)
                return None

            check("the app opens online", visit("/index.html?ns=sw-test") is not None)
            controlled = False
            for _ in range(50):
                if js("!!(navigator.serviceWorker && navigator.serviceWorker.controller)"):
                    controlled = True
                    break
                time.sleep(0.2)
            check("the service worker takes control", controlled)
            visit("/?ns=sw-test")  # a second visit through the worker fills the cache for "/"
            js("const i = document.querySelector('#quick-input'); i.value = 'Việc ngoại tuyến';"
               "document.querySelector('#quick-add').requestSubmit(); true")

            MODE["now"] = "down"
            t = visit("/?ns=sw-test")
            check("no connection: the app still opens", t is not None)
            cards = js("Array.from(document.querySelectorAll('.card-title'), (e) => e.textContent).join()")
            check("no connection: the tasks are still there", cards == "Việc ngoại tuyến", repr(cards))

            MODE["now"] = "error"
            t = visit("/index.html?ns=sw-test")
            check("server error (503): the cached app opens instead", t is not None and
                  js("!!document.querySelector('#quick-input')"))

            MODE["now"] = "slow"
            t = visit("/?ns=sw-test", limit=SLOW_SECONDS + 10)
            check("very slow network: the cached app opens within ~5 seconds", t is not None and t < 7.5,
                  "took %s s" % (None if t is None else round(t, 1)))

            MODE["now"] = "normal"
            time.sleep(11)  # let the worker go back to network-first
            MODE["now"] = "v2"
            visit("/?ns=sw-test")
            check("a new version shows up on the next visit",
                  js("!!document.querySelector('meta[name=\"x-version\"]')"))
        finally:
            MODE["now"] = "normal"
            chrome.close()
            server.shutdown()

    passed = sum(results)
    print("RESULT: %s %d/%d" % ("PASS" if passed == len(results) else "FAIL", passed, len(results)))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
