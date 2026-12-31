#!/bin/sh
# Everything Content Machine needs, in one go: Python packages, the cut-out model and the pixel engine.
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
command -v codex >/dev/null || echo "Vlogs also need the Codex CLI, signed in with ChatGPT. Pixel scenes do not."
echo "Ready. Try: ./vlog-cut pixel pixel/examples/late.json --to my-first-scene --shape 16x9"
