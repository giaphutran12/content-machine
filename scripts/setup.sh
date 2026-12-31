#!/bin/sh
# Everything Content Machine needs, in one go: Python packages, the cut-out model, the pixel engine and the drawing browser.
set -eu
cd "$(dirname "$0")/.."
missing=""
for tool in uv ffmpeg ffprobe python3 curl; do command -v "$tool" >/dev/null || missing="$missing $tool"; done
if [ -n "$missing" ]; then
  echo "Install these first:$missing" >&2
  [ "$(uname -s)" = Darwin ] && echo "  brew install uv ffmpeg" >&2
  exit 1
fi
[ -d .venv ] || uv venv -q --python 3.12
uv pip install -q --python .venv/bin/python -r requirements.txt
sh scripts/get-matte-model.sh
sh scripts/get-pixel-engine.sh
# The browser that draws designs. It has no window. On Linux it also needs a few system libraries.
if ! .venv/bin/playwright install chromium --only-shell; then echo "The drawing browser could not be downloaded." >&2; exit 1; fi
if [ "$(uname -s)" = Linux ]; then .venv/bin/playwright install-deps chromium || echo "Run this once as an administrator: .venv/bin/playwright install-deps chromium" >&2; fi
command -v codex >/dev/null || echo "Vlogs also need the Codex CLI, signed in with ChatGPT. Pixel scenes and designs do not."
echo "Ready. Try: ./vlog-cut design meadow --to my-first-design --shape 16x9"
