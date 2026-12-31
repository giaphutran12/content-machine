#!/bin/sh
# Makes one of everything with `vlog-cut design`, then gives it bad pages, each of which it must refuse for the right reason.
set -eu
cd "$(dirname "$0")/.."
work=$(mktemp -d "${TMPDIR:-/tmp}/design-smoke.XXXXXX")

./vlog-cut design poster --to "$work/out"
./vlog-cut design thumbnail --to "$work/out"
./vlog-cut design carousel --to "$work/out" --shape 4x5
./vlog-cut design app --to "$work/out" --shape 4x5 --draft
./vlog-cut design chart --to "$work/out" --shape 9x16 --draft
ffmpeg -v error -y -f lavfi -i "color=0x35536b:s=1280x720:r=30:d=5" -f lavfi -i "sine=330:d=5" -shortest "$work/clip.mp4"
./vlog-cut design name-tag --to "$work/out" --shape 9x16 --draft --over "$work/clip.mp4"
test -f "$work/out/carousel_4x5.pdf"
# A page must know its shape from the start, however slow the computer is.
for try in 1 2 3 4 5 6 7 8; do ./vlog-cut design carousel --to "$work/again" >/dev/null; done

# The whole 3D world, one picture of it.
mkdir "$work/world"
cat > "$work/world/index.html" <<'PAGE'
<!doctype html><html data-shapes="1x1" data-wait><link rel="stylesheet" href="/kit/base.css"><div id="w" style="position:absolute;inset:0"></div>
<script type="importmap">{ "imports": { "three": "/kit/three/three.module.js", "three/addons/": "/kit/three/addons/" } }</script>
<script type="module">
import { draw, openMeadow } from "/kit/meadow/meadow.js";
openMeadow(document.querySelector("#w"), { grown: true });
for (let i = 0; i < 3; i++) { draw({ x: -2.6, z: 14.6, high: 1, turn: 0.16, tilt: 0.1 }, 1 / 30); }
delete document.documentElement.dataset.wait;
</script></html>
PAGE
time ./vlog-cut design "$work/world" --to "$work/out" --draft

refuses() { # name, reason, page
  mkdir "$work/$1"
  printf '<!doctype html><html data-shapes="4x5"><link rel="stylesheet" href="/kit/base.css"><style>p{position:absolute;left:100px;top:200px}</style>%s</html>' "$3" > "$work/$1/index.html"
  if ./vlog-cut design "$work/$1" --to "$work/bad" > "$work/$1.log" 2>&1; then echo "FAILED: accepted $1" >&2; exit 1; fi
  grep -q "$2" "$work/$1.log" || { echo "FAILED: $1 was refused for another reason:" >&2; cat "$work/$1.log" >&2; exit 1; }
  echo "refused: $2"
}
refuses pale "too pale" '<p style="color:#ddd">Pale words</p>'
refuses tiny "too small" '<p style="font-size:14px">Tiny words</p>'
refuses off "runs off the frame" '<p style="white-space:nowrap;font-size:120px">These words go on and on and on</p>'
refuses cut "cut off by its box" '<p style="width:120px;overflow:hidden;white-space:nowrap">Words in a small box</p>'
refuses stacked "on top of each other" '<p>First words</p><p>Second words</p>'
refuses font "not packed" '<p style="font-family:Georgia">Borrowed letters</p>'
refuses internet "asks the internet" '<p>Fine</p><img src="https://example.com/a.png">'
refuses missing "missing file" '<p>Fine</p><img src="nothing.png">'
refuses broken "nope is not defined" '<p>Fine</p><script>nope()</script>'
echo "Design smoke passed: $work/out"
