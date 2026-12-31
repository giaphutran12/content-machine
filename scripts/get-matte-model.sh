#!/bin/sh
# Download the person cut-out model once (MODNet, Apache-2.0, 26 MB). No account needed.
set -eu
dest="${MATTE_MODEL:-$HOME/.cache/content-machine/modnet.onnx}"
sha=07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9
check() { python3 -c 'import hashlib,sys; sys.exit(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest() != sys.argv[2])' "$1" "$sha"; }
if [ -f "$dest" ] && check "$dest"; then echo "Matte model ready: $dest"; exit 0; fi
mkdir -p "$(dirname "$dest")"
curl -fsSL --retry 3 -o "$dest.part" https://huggingface.co/Xenova/modnet/resolve/fa2fa546052fba4c08921230a26cc69a333fca12/onnx/model.onnx
check "$dest.part" || { rm -f "$dest.part"; echo "Matte model checksum mismatch" >&2; exit 1; }
mv "$dest.part" "$dest"
echo "Matte model ready: $dest"
