#!/usr/bin/env python3
"""Service worker test: once opened, the app still starts when the network is down, failing or very
slow; a new version shows up as soon as the network answers; and a page never mixes files from two
deploys, even on a slow link right after a deploy.

Drives headless Chrome over the DevTools pipe and serves the repo from a small local server whose
behaviour each step switches. Like GitHub Pages it ignores query strings and lets browsers cache files
for 10 minutes. "Deploy 2" is simulated: every file gets a version mark and the ?v= stamp changes.
Standard library only. Usually run through tests/run.sh.
"""
import http.server
import json
import mimetypes
import os
import re
import select
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CHROME = os.environ.get("CHROME") or "google-chrome"
# net: normal | down (hang up) | error (503) | gone (404) | slow (every answer takes SLOW_SECONDS)
# page_deploy: when set, index.html still comes from that deploy (a cache on the way not yet updated)
# sw_note: text added to sw.js only (a new worker with the same stamp); sw_only: every other file answers 503
STATE = {"net": "normal", "deploy": 1, "slow_core": 0, "page_deploy": 0, "sw_note": "", "sw_only": False}
SLOW_SECONDS = 12
mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("text/javascript", ".js")
_m = re.search(rb"const VERSION = '([^']+)'", open(os.path.join(ROOT, "sw.js"), "rb").read())
STAMP = _m.group(1) if _m else None  # the ?v= of the files in the repo


def with_deploy_marks(path, body, n):
    """Mark every file with the deploy it comes from; deploy 2 also gets a new ?v= stamp."""
    mark = str(n).encode()
    new_stamp = STAMP + b"-" + mark if STAMP and n > 1 else STAMP
    if path.endswith("index.html"):
        body = body.replace(b"</head>", b'<meta name="x-version" content="' + mark + b'"></head>', 1)
        if STAMP and n > 1:
            body = body.replace(b"?v=" + STAMP + b'"', b"?v=" + new_stamp + b'"')
    elif path.endswith("/sw.js"):
        if STAMP and n > 1:
            body = body.replace(b"const VERSION = '" + STAMP + b"'", b"const VERSION = '" + new_stamp + b"'")
        body += b"\n// deploy " + mark + b"\n"
    elif path.endswith(".js") and "/assets/" in path:
        name = os.path.basename(path)[:-3].encode()
        body += b"\n;window.__v_" + name + b" = '" + mark + b"';\n"
    elif path.endswith(".css"):
        body += b'\n:root { --x-version: "' + mark + b'"; }\n'
    return body


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.0"

    def log_message(self, *args):
        pass

    def do_GET(self):
        net = STATE["net"]
        if net == "down":  # hang up without an answer: a network error for the browser
            self.close_connection = True
            return
        if net in ("error", "gone"):
            self.send_response(503 if net == "error" else 404)
            self.send_header("Content-Type", "text/plain")
            self.end_headers()
            self.wfile.write(b"Service Unavailable" if net == "error" else b"Not Found")
            return
        if net == "slow":
            time.sleep(SLOW_SECONDS)
        path = urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)
        if path.endswith("/core.js") and STATE["slow_core"]:
            time.sleep(STATE["slow_core"])
        if path.endswith("/"):
            path += "index.html"
        if STATE["sw_only"] and not path.endswith("/sw.js"):
            self.send_response(503)
            self.end_headers()
            return
        full = os.path.realpath(os.path.join(ROOT, path.lstrip("/")))
        if not full.startswith(ROOT + os.sep) or not os.path.isfile(full):
            self.send_response(404)
            self.end_headers()
            return
        deploy = STATE["page_deploy"] if path.endswith("/index.html") and STATE["page_deploy"] else STATE["deploy"]
        with open(full, "rb") as f:
            body = with_deploy_marks(path, f.read(), deploy)
        if path.endswith("/sw.js") and STATE["sw_note"]:
            body += b"\n// " + STATE["sw_note"].encode() + b"\n"
        self.send_response(200)
        self.send_header("Content-Type", mimetypes.guess_type(full)[0] or "application/octet-stream")
        self.send_header("Cache-Control", "max-age=600")  # what GitHub Pages sends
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
            # --disable-extensions: see tests/run.sh (a new profile's own extensions stop service workers)
            [CHROME, "--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
             "--disable-extensions", "--user-data-dir=" + profile, "--remote-debugging-pipe", "about:blank"],
            preexec_fn=fds, pass_fds=(3, 4), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        os.close(to_chrome_r)
        os.close(from_chrome_w)
        self.buf = b""
        self.seq = 0
        self.events = []

    def _read(self, timeout):
        deadline = time.time() + timeout
        while b"\0" not in self.buf:
            left = deadline - time.time()
            if left <= 0 or not select.select([self.r], [], [], left)[0]:  # a plain read would wait for ever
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
        print(("ok   " if ok else "FAIL ") + name + ("" if ok else "\n       " + str(detail)))

    with tempfile.TemporaryDirectory(prefix="sw-test-") as profile:
        chrome = Chrome(profile)
        try:
            target = chrome.send("Target.createTarget", {"url": "about:blank"})["targetId"]
            s = chrome.send("Target.attachToTarget", {"targetId": target, "flatten": True})["sessionId"]
            chrome.send("Runtime.enable", session=s)

            def js(expr, timeout=60):
                r = chrome.send("Runtime.evaluate", {"expression": expr, "awaitPromise": True,
                                                     "returnByValue": True}, session=s, timeout=timeout)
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

            # Which deploy each part of the page came from: the page, its three scripts and its styles.
            versions = ("[(document.querySelector('meta[name=\"x-version\"]') || {}).content, window.__v_core,"
                        " window.__v_theme, window.__v_app, getComputedStyle(document.documentElement)"
                        ".getPropertyValue('--x-version').trim().replace(/\"/g, '')].join()")

            def settled():
                """Let the browser look for a new service worker and wait until it has taken over."""
                return js("""(async () => {
                  const reg = await navigator.serviceWorker.getRegistration();
                  try { await reg.update(); } catch (e) { /* offline */ }
                  const w = reg.installing || reg.waiting;
                  if (w) await new Promise((done) => {
                    const check = () => { if (w.state === 'activated' || w.state === 'redundant') done(); };
                    w.addEventListener('statechange', check);
                    check();
                  });
                  return (await caches.keys()).join();
                })()""", timeout=90)

            check("the app opens online", visit("/index.html?ns=sw-test") is not None)
            controlled = False
            for _ in range(50):
                if js("!!(navigator.serviceWorker && navigator.serviceWorker.controller)"):
                    controlled = True
                    break
                time.sleep(0.2)
            check("the service worker takes control", controlled)
            settled()
            visit("/?ns=sw-test")
            js("const i = document.querySelector('#quick-input'); i.value = 'Việc ngoại tuyến';"
               "document.querySelector('#quick-add').requestSubmit(); true")

            STATE["net"] = "down"
            t = visit("/?ns=sw-test")
            check("no connection: the app still opens", t is not None)
            cards = js("Array.from(document.querySelectorAll('.card-title'), (e) => e.textContent).join()")
            check("no connection: the tasks are still there", cards == "Việc ngoại tuyến", repr(cards))
            v = js(versions)
            check("no connection: every file is from the same deploy", v == "1,1,1,1,1", v)

            STATE["net"] = "error"
            t = visit("/index.html?ns=sw-test")
            check("server error (503): the cached app opens instead", t is not None)

            STATE["net"] = "gone"
            t = visit("/?ns=sw-test")
            check("page gone (404): the cached app still opens, so the data can be exported", t is not None)

            STATE["net"] = "slow"
            t = visit("/?ns=sw-test", limit=SLOW_SECONDS + 10)
            check("very slow network: the cached app opens within ~5 seconds", t is not None and t < 7.5,
                  "took %s s" % (None if t is None else round(t, 1)))

            STATE["net"] = "normal"
            time.sleep(SLOW_SECONDS - 4)  # let the slow answers above finish
            STATE["deploy"] = 2
            STATE["slow_core"] = 6
            t = visit("/?ns=sw-test", limit=40)
            v = js(versions)
            check("right after a deploy, on a slow link, the page starts with files of one deploy",
                  t is not None and v in ("1,1,1,1,1", "2,2,2,2,2"), "took %s s, versions %s" % (t, v))
            STATE["slow_core"] = 0

            caches_now = settled()
            t = visit("/?ns=sw-test")
            v = js(versions)
            check("the new version shows up", t is not None and v == "2,2,2,2,2", "versions %s, caches %s" % (v, caches_now))

            STATE["net"] = "down"
            t = visit("/?ns=sw-test")
            v = js(versions)
            check("offline after the update: the new version, whole", t is not None and v == "2,2,2,2,2",
                  "took %s s, versions %s" % (t, v))

            # Deploy 3, but a cache on the way still hands out deploy 2's page: a worker installed with it
            # would keep a page asking for files it does not have.
            STATE["net"] = "normal"
            STATE["deploy"] = 3
            STATE["page_deploy"] = 2
            caches_now = settled()
            STATE["net"] = "down"
            t = visit("/?ns=sw-test")
            v = js(versions)
            kept = "qlcv-" + (STAMP or b"").decode() + "-2"
            check("a new worker given the previous deploy's page does not take over: offline still works",
                  t is not None and v == "2,2,2,2,2" and caches_now == kept,
                  "took %s s, versions %s, caches %s (expected only %s)" % (t, v, caches_now, kept))
            STATE["net"] = "normal"
            STATE["page_deploy"] = 0
            caches_now = settled()
            STATE["net"] = "down"
            t = visit("/?ns=sw-test")
            v = js(versions)
            check("once the page is the new one too, the new version installs, whole",
                  t is not None and v == "3,3,3,3,3", "took %s s, versions %s, caches %s" % (t, v, caches_now))

            # A worker changed without a new stamp (so with the same cache name) whose install fails on a bad
            # link: the cache the worker in charge serves from must survive it.
            STATE["net"] = "normal"
            STATE["sw_note"] = "same stamp, new worker"
            STATE["sw_only"] = True
            caches_now = settled()
            STATE["sw_only"] = False
            STATE["net"] = "down"
            t = visit("/?ns=sw-test")
            v = js(versions)
            kept = "qlcv-" + (STAMP or b"").decode() + "-3"
            check("a worker with the same stamp that fails to install leaves the app working offline",
                  t is not None and v == "3,3,3,3,3" and caches_now == kept,
                  "took %s s, versions %s, caches %s (expected %s)" % (t, v, caches_now, kept))
            STATE["sw_note"] = ""
        finally:
            STATE["net"] = "normal"
            chrome.close()
            server.shutdown()

    passed = sum(results)
    print("RESULT: %s %d/%d" % ("PASS" if passed == len(results) else "FAIL", passed, len(results)))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
