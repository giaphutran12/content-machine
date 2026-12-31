#!/bin/sh
# Redraws the built-in characters, props and tiles. Only needed after changing the art.
set -e
cd "$(dirname "$0")/.."
uv run -q --with pyyaml python art/cast.py art/looks.json assets/sprites
uv run -q --with pyyaml --with pillow python art/make_props.py assets/sprites
