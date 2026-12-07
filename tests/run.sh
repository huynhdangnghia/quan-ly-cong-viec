#!/usr/bin/env bash
# Run the browser test pages in headless Chrome and print their results.
#   tests/run.sh                      # serve this folder on 127.0.0.1 and test it
#   tests/run.sh core                 # only tests/core.test.html (also: e2e, sw)
#   BASE_URL=https://huynhdangnghia.github.io/quan-ly-cong-viec tests/run.sh   # test the live site
# "sw" (tests/sw_test.py) checks offline use; it needs its own local server, so BASE_URL skips it.
# Locally, every run first checks that the files carry their version stamp (python3 tools/stamp.py) and
# tests that tool (tests/stamp_test.py).
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CHROME="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}"
[[ -x "$CHROME" ]] || { echo "Chrome/Chromium not found (set CHROME=...)" >&2; exit 2; }
LIVE="${BASE_URL:-}"

pages=()
run_sw=0
case "${1:-all}" in
  core) pages=(core) ;;
  e2e)  pages=(e2e) ;;
  sw)   run_sw=1 ;;
  *)    pages=(core e2e); run_sw=1 ;;
esac

WORK="$(mktemp -d)"
cleanup() { [[ -n "${SRV:-}" ]] && kill "$SRV" 2>/dev/null; rm -rf "$WORK"; }
trap cleanup EXIT

if [[ -z "${BASE_URL:-}" ]]; then
  PORT="$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')"
  python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT" >"$WORK/server.log" 2>&1 &
  SRV=$!
  for _ in $(seq 50); do
    curl -fsS -o /dev/null "http://127.0.0.1:$PORT/index.html" 2>/dev/null && break
    sleep 0.1
  done
  BASE_URL="http://127.0.0.1:$PORT"
fi

# A run that hangs is a failure, not a wait without end (macOS has no timeout(1): runs are then unlimited).
limit=()
command -v timeout >/dev/null 2>&1 && limit=(timeout 600)

status=0
if [[ -z "$LIVE" ]]; then
  echo "== stamp  (the ?v= version of the files in index.html and sw.js)"
  python3 -I "$ROOT/tools/stamp.py" --check || status=1
  python3 -I "$ROOT/tests/stamp_test.py" || status=1
fi
# ${pages[@]+...}: an empty array is an "unbound variable" under set -u in bash before 4.4 (macOS)
for p in ${pages[@]+"${pages[@]}"}; do
  url="$BASE_URL/tests/$p.test.html"
  echo "== $p  ($url)"
  # --disable-extensions: in a new profile Chrome installs its own extensions a few seconds after start
  # and stops every service worker then; a page load reaching the app's worker at that moment never ends.
  ${limit[@]+"${limit[@]}"} "$CHROME" --headless --disable-gpu --no-first-run --no-default-browser-check \
    --disable-extensions --user-data-dir="$WORK/profile-$p" --window-size=1400,1000 \
    --virtual-time-budget="${BUDGET:-60000}" --dump-dom "$url" >"$WORK/$p.html" 2>"$WORK/$p.err"
  python3 -I - "$WORK/$p.html" <<'PY' || status=1
import html, re, sys
src = open(sys.argv[1], encoding="utf-8").read()
m = re.search(r'<pre id="out">(.*?)</pre>', src, re.S)
text = html.unescape(m.group(1)) if m else "(no output: the page did not finish)"
print(text)
sys.exit(0 if "RESULT: PASS" in text else 1)
PY
done

if (( run_sw )); then
  echo "== sw  (service worker: offline, server error, slow network)"
  if [[ -n "$LIVE" ]]; then
    echo "skipped: needs its own local server"
  else
    CHROME="$CHROME" ${limit[@]+"${limit[@]}"} python3 -I "$ROOT/tests/sw_test.py" || status=1
  fi
fi
exit $status
