#!/usr/bin/env python3
"""tools/stamp.py on copies of the site: the stamp comes from what the files say, not from how their lines
end, and a script the page loads but the service worker does not keep is reported, not stamped around.
Standard library only. Usually run through tests/run.sh.
"""
import os
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TEXT = (".html", ".js", ".css", ".webmanifest", ".svg")


def copy_site(dst):
    for name in ("index.html", "sw.js", "manifest.webmanifest"):
        shutil.copy(os.path.join(ROOT, name), dst)
    shutil.copytree(os.path.join(ROOT, "assets"), os.path.join(dst, "assets"))
    os.makedirs(os.path.join(dst, "tools"))
    shutil.copy(os.path.join(ROOT, "tools", "stamp.py"), os.path.join(dst, "tools"))


def stamp(site, *args):
    r = subprocess.run([sys.executable, "-I", os.path.join(site, "tools", "stamp.py")] + list(args),
                       capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr


def version(site):
    with open(os.path.join(site, "sw.js"), encoding="utf-8") as f:
        return re.search(r"const VERSION = '([^']*)'", f.read()).group(1)


def to_crlf(site):
    """What a Windows checkout with core.autocrlf does to the text files."""
    for folder, _, files in os.walk(site):
        for name in files:
            if name.endswith(TEXT):
                path = os.path.join(folder, name)
                with open(path, "rb") as f:
                    data = f.read().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
                with open(path, "wb") as f:
                    f.write(data)


def has_crlf(path):
    with open(path, "rb") as f:
        return b"\r\n" in f.read()


def main():
    results = []

    def check(name, ok, detail=""):
        results.append(ok)
        print(("ok   " if ok else "FAIL ") + name + ("" if ok else "\n       " + str(detail).strip()))

    repo_version = version(ROOT)
    with tempfile.TemporaryDirectory(prefix="stamp-test-") as tmp:
        site = os.path.join(tmp, "crlf")
        os.makedirs(site)
        copy_site(site)
        to_crlf(site)
        code, out = stamp(site, "--check")
        check("Windows line endings: the same files have the same stamp", code == 0, out)
        code, out = stamp(site)
        check("stamping there keeps the stamp", code == 0 and version(site) == repo_version,
              "exit %s, version %s (repo %s): %s" % (code, version(site), repo_version, out))
        check("and writes index.html and sw.js with Unix line endings",
              not has_crlf(os.path.join(site, "index.html")) and not has_crlf(os.path.join(site, "sw.js")))

        site = os.path.join(tmp, "edited")
        os.makedirs(site)
        copy_site(site)
        with open(os.path.join(site, "assets", "app.js"), "a", encoding="utf-8") as f:
            f.write("\n// a change\n")
        code, out = stamp(site, "--check")
        check("a changed file without a new stamp fails the check", code == 1, out)
        code, out = stamp(site)
        code2, out2 = stamp(site, "--check")
        check("stamping fixes it", code == 0 and code2 == 0 and version(site) != repo_version, out + out2)

        site = os.path.join(tmp, "unlisted")
        os.makedirs(site)
        copy_site(site)
        with open(os.path.join(site, "assets", "extra.js"), "w", encoding="utf-8") as f:
            f.write("window.extra = 1;\n")
        index = os.path.join(site, "index.html")
        with open(index, encoding="utf-8") as f:
            html = f.read()
        with open(index, "w", encoding="utf-8", newline="\n") as f:
            f.write(html.replace("</body>", '  <script src="assets/extra.js"></script>\n</body>', 1))
        code, out = stamp(site)
        check("a page script the service worker does not keep: stamping refuses and says why",
              code == 1 and "VERSIONED" in out, "exit %s: %s" % (code, out))
        code, out = stamp(site, "--check")
        check("and the check fails without advising to stamp, which cannot fix it",
              code == 1 and "VERSIONED" in out and "assets/extra.js" in out and "tools/stamp.py" not in out,
              "exit %s: %s" % (code, out))

    passed = sum(results)
    print("RESULT: %s %d/%d" % ("PASS" if passed == len(results) else "FAIL", passed, len(results)))
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
