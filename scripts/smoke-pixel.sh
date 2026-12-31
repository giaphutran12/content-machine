#!/bin/sh
# Draws a custom character, renders a voiced scene in all three shapes at half size, and measures the result.
set -eu
pkg=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
base=$(mktemp -d "${TMPDIR:-/tmp}/pixel-smoke.XXXXXX")
echo "Synthetic scene: $base"
for n in 1 2; do
  ffmpeg -v error -f lavfi -i "sine=frequency=$((n * 110 + 110)):duration=1.4:sample_rate=48000,tremolo=f=5:d=0.8" "$base/line$n.wav"
done
cat > "$base/scene.json" <<'JSON'
{"place": "cafe", "weather": "rain", "sign": "MỞ CỬA", "cast": [
  {"name": "Auntie", "sheet": "auntie", "at": -0.6},
  {"name": "Me", "look": {"top": "#2f5d8a", "legs": "shorts", "hat": "cap", "skin": "brown"}, "at": 1.6, "faces": "left"}],
 "steps": [
  {"do": "walk", "who": "Me", "to": 0.7},
  {"do": "say", "who": "Auntie", "text": "Ướt hết rồi con ơi!", "voice": "line1.wav", "shot": "talk"},
  {"do": "act", "who": "Me", "move": "wave", "seconds": 0.5},
  {"do": "say", "who": "Me", "text": "One iced coffee.", "voice": "line2.wav", "shot": "close", "cut": true}]}
JSON
"$pkg/vlog-cut" pixel "$base/scene.json" --to "$base/film" --draft
for shape in 4x5 9x16 16x9; do
  loud=$(ffmpeg -nostdin -i "$base/film/pixel_$shape.mp4" -af ebur128 -f null - 2>&1 | sed -n 's/^ *I: *\(-[0-9.]*\) LUFS.*/\1/p' | tail -1)
  python3 -c 'import sys; v=float(sys.argv[1]); print(sys.argv[2], v, "LUFS"); sys.exit(not -15 <= v <= -13)' "$loud" "$shape"
done
echo "Pixel smoke passed"
