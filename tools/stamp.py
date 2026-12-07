#!/usr/bin/env python3
"""Stamp the app's files with a version made from their content. Run it after changing any of them.

It writes the stamp as ?v=… on the styles and scripts index.html loads, and as VERSION in sw.js. The
service worker keeps each stamp's files together, so a page never runs with files from two deploys.

    python3 tools/stamp.py           # update the stamp
    python3 tools/stamp.py --check   # only check it (tests/run.sh does this): exit 1 if out of date
"""
import hashlib
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SW = ROOT / "sw.js"
INDEX = ROOT / "index.html"
STAMP = re.compile(r"\?v=[0-9a-z]*")
VERSION = re.compile(r"const VERSION = '([^']*)'")
TEXT = (".html", ".js", ".css", ".webmanifest", ".svg", ".json")


def shell_lists(sw_text):
    """The FILES and VERSIONED lists of sw.js, as paths from the repo root."""
    def grab(name):
        m = re.search(name + r" = \[([^\]]*)\]", sw_text)
        if not m:
            sys.exit("sw.js: no %s list" % name)
        return re.findall(r"'\./([^']+)'", m.group(1))
    return grab("FILES"), grab("VERSIONED")


def compute():
    sw = SW.read_text(encoding="utf-8")
    files, versioned = shell_lists(sw)
    digest = hashlib.sha256()
    for name in sorted(set(files + versioned)):
        data = (ROOT / name).read_bytes()
        if name.endswith(TEXT):  # the same text with Windows line endings is the same file
            data = data.replace(b"\r\n", b"\n")
        if name == "index.html":  # its own stamps are not part of what it is
            data = STAMP.sub("", data.decode("utf-8")).encode("utf-8")
        digest.update(name.encode("utf-8") + b"\0" + data + b"\0")
    # The worker too, less its own VERSION: a changed worker gets a new cache instead of sharing the old one's.
    worker = VERSION.sub("const VERSION = ''", sw, count=1).encode("utf-8")
    digest.update(b"sw.js\0" + worker + b"\0")
    return digest.hexdigest()[:12], versioned, sw


def page_refs(html):
    """(path, stamp) of every style and script index.html loads."""
    return re.findall(r'(?:src|href)="(?:\./)?(assets/[^"?]+\.(?:css|js))(?:\?v=([0-9a-z]*))?"', html)


def write(path, text):
    with open(path, "w", encoding="utf-8", newline="\n") as f:  # Unix line endings on every system
        f.write(text)


def main():
    version, versioned, sw = compute()
    html = INDEX.read_text(encoding="utf-8")
    refs = page_refs(html)
    loaded = sorted(set(p for p, _ in refs))
    if loaded != sorted(versioned):
        # Stamping cannot fix this: a file the page needs would not be kept for offline use, or one is
        # kept that the page never asks for.
        for path in sorted(set(loaded) - set(versioned)):
            print("FAIL index.html loads %s, which sw.js does not keep: add it to VERSIONED in sw.js" % path)
        for path in sorted(set(versioned) - set(loaded)):
            print("FAIL sw.js VERSIONED lists %s, which index.html does not load" % path)
        return 1
    current = VERSION.search(sw)
    stale = not current or current.group(1) != version or any(v != version for _, v in refs)

    if "--check" in sys.argv[1:]:
        if stale:
            print("FAIL the stamp is out of date: the files are now version %s\n       run: python3 tools/stamp.py"
                  % version)
        else:
            print("ok   index.html and sw.js carry the files' version (%s)" % version)
        return 1 if stale else 0

    for path in versioned:
        html = re.sub(r'((?:src|href)="(?:\./)?' + re.escape(path) + r')(?:\?v=[0-9a-z]*)?"',
                      lambda m: m.group(1) + '?v=' + version + '"', html)
    write(INDEX, html)
    write(SW, VERSION.sub("const VERSION = '%s'" % version, sw, count=1))
    print("stamped version %s" % version)
    return 0


if __name__ == "__main__":
    sys.exit(main())
