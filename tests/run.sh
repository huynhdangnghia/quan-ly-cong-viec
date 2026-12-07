#!/usr/bin/env bash
# Run the browser test pages in headless Chrome and print their results.
#   tests/run.sh                      # serve this folder on 127.0.0.1 and test it
#   tests/run.sh core                 # only tests/core.test.html
#   BASE_URL=https://huynhdangnghia.github.io/quan-ly-cong-viec tests/run.sh   # test the live site
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CHROME="${CHROME:-$(command -v google-chrome || command -v chromium || command -v chromium-browser)}"
[[ -x "$CHROME" ]] || { echo "Chrome/Chromium not found (set CHROME=...)" >&2; exit 2; }

pages=()
case "${1:-all}" in
  core) pages=(core) ;;
  e2e)  pages=(e2e) ;;
  *)    pages=(core e2e) ;;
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

status=0
for p in "${pages[@]}"; do
  url="$BASE_URL/tests/$p.test.html"
  echo "== $p  ($url)"
  "$CHROME" --headless --disable-gpu --no-first-run --no-default-browser-check \
    --user-data-dir="$WORK/profile-$p" --window-size=1400,1000 \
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
exit $status
