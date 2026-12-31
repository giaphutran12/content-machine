"""Draws the props (motorbike, heavy bag, stool, table, plant) with SpriteKiln, and the wall, road and city tiles."""
from pathlib import Path
import random
import shutil
import subprocess
import sys
import tempfile
import yaml
from cast import SPRITEKILN
from PIL import Image, ImageDraw

HERE = Path(__file__).parent
TILES = HERE.parent / "assets/tiles"
TILES.mkdir(parents=True, exist_ok=True)

SPRITES = Path(sys.argv[1]).resolve()
PALETTE = {"ramps": {
    "rubber": ["#07070a", "#121218", "#20212a", "#353742"],
    "paint":  ["#0a1416", "#12302f", "#1d5350", "#2f7d74", "#6bb5a4"],
    "chrome": ["#101218", "#2c313c", "#555e6c", "#8d98a5", "#d5dde2"],
    "seat":   ["#100a0a", "#241817", "#3d2925", "#5d4238"],
    "red":    ["#16070a", "#46101a", "#841f28", "#bb3a34", "#e4735a"],
    "canvas": ["#160c08", "#3d2015", "#6b3a22", "#965732", "#c08350"],
    "blue":   ["#0a1020", "#173055", "#245089", "#3a77b8", "#7fb0da"],
    "leaf":   ["#07120c", "#12301c", "#20502b", "#3d7a3a", "#76a855"],
    "clay":   ["#180b08", "#46201a", "#7a3b2a", "#a85c40"],
    "glass":  ["#160d08", "#4a2a16", "#8a5a34", "#d8c4a0", "#f4ead2"],
    "tail":   ["#3a0505", "#ff2a1a", "#ff8a60"],
}}


def prop(name, size, center_y, materials, parts, animations=None, channels=None, bones=None):
    spec = {
        "spritekiln": 1, "name": name, "kind": "prop", "view": "side", "size": size, "directions": 1,
        "palette": "palette.yaml",
        "camera": {"pitch": 6, "scale": 0.03846, "center": [0, center_y, 0]}, "shadow": None,
        "brief": {"summary": name}, "materials": materials, "channels": channels or {}, "bones": bones or {},
        "parts": parts, "animations": animations or {"idle": {"frames": 1, "ms": 500, "channels": {}}},
    }
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        (folder / "palette.yaml").write_text(yaml.safe_dump(PALETTE))
        (folder / f"{name}.yaml").write_text(yaml.safe_dump(spec, sort_keys=False, width=140))
        subprocess.run([*SPRITEKILN, "render", f"{name}.yaml", "-o", "out"], cwd=folder, check=True, capture_output=True)
        found = next(folder.glob(f"out/**/{name}.json")).parent
        for kind in (".json", ".png", "_normal.png", "_emissive.png"):
            shutil.copy(found / f"{name}{kind}", SPRITES / f"{name}{kind}")


def ramp(name, **extra):
    return {"ramp": name, **extra}


def part(material, *prims, **extra):
    return {"material": material, "prims": list(prims), **extra}


def tube(r, *pts):
    return {"tube": {"pts": [list(p) for p in pts], "r": r}}


def ball(c, r, rot=(0, 0, 0)):
    return {"ellipsoid": {"c": list(c), "r": list(r), "rot": list(rot)}}


wheel = lambda x: {"torus": {"c": [x, 0.27, 0], "R": 0.21, "r": 0.055, "rot": [1.5708, 0, 0]}}
prop("motorbike", 96, 0.75, {
    "rubber": ramp("rubber"), "paint": ramp("paint"), "chrome": ramp("chrome", finish="metal"), "seat": ramp("seat"),
    "tail": ramp("tail", emissive=True, band=1, outline=False),
}, {
    "tyres": part("rubber", wheel(-0.62), wheel(0.62)),
    "hubs": part("chrome", *[{"cylinder": {"a": [x, 0.27, -0.05], "b": [x, 0.27, 0.05], "r": 0.07}} for x in (-0.62, 0.62)]),
    "forks": part("chrome", tube(0.03, (0.62, 0.27, 0.07), (0.52, 0.60, 0.07), (0.42, 0.95, 0.05)),
                  tube(0.028, (0.44, 0.98, 0.1), (0.36, 1.08, 0.16), (0.24, 1.06, 0.2))),
    "engine": part("chrome", {"box": {"c": [0.0, 0.33, 0], "half": [0.17, 0.10, 0.10], "round": 0.04}},
                   tube(0.04, (0.0, 0.24, 0.12), (-0.35, 0.22, 0.14), (-0.78, 0.30, 0.14))),
    "body": part("paint", ball((0.40, 0.72, 0), (0.12, 0.27, 0.12), (0, 0, 0.32)), ball((0.12, 0.47, 0), (0.30, 0.10, 0.11), (0, 0, -0.12)),
                 ball((-0.38, 0.60, 0), (0.36, 0.13, 0.13), (0, 0, -0.12)), ball((0.62, 0.52, 0), (0.24, 0.045, 0.08), (0, 0, -0.25)), blend=0.05),
    "seat": part("seat", ball((-0.30, 0.76, 0), (0.36, 0.065, 0.12), (0, 0, -0.08))),
    "lamp": part("chrome", ball((0.50, 0.96, 0), (0.08, 0.075, 0.07))),
    "tail": part("tail", ball((-0.75, 0.66, 0), (0.035, 0.045, 0.05)), min_cover=1, priority=2),
})

SWAY = {"rot": "[0, 0, swing]", "parent": "root", "pos": [0, 2.95, 0]}
prop("heavybag", 96, 1.6, {"red": ramp("red"), "canvas": ramp("canvas"), "chain": ramp("chrome")}, {
    "bag": part("red", {"cylinder": {"a": [0, -1.0, 0], "b": [0, -2.15, 0], "r": 0.21, "round": 0.05}}, space="top"),
    "tape": part("canvas", {"cylinder": {"a": [0, -1.50, 0], "b": [0, -1.72, 0], "r": 0.217}}, space="top"),
    "chain": part("chain", tube(0.024, (0, 0, 0), (0, -0.5, 0), (0, -0.72, 0)), tube(0.02, (0, -0.72, 0), (-0.1, -0.86, 0), (-0.17, -1.0, 0)),
                  tube(0.02, (0, -0.72, 0), (0.1, -0.86, 0), (0.17, -1.0, 0)), space="top", min_cover=2),
}, {"idle": {"frames": 8, "ms": 220, "channels": {"swing": "0.018*sin(p)"}},
    "hit": {"loop": False, "keys": [{"ms": m, "set": {"swing": s}} for m, s in
            ((60, 0.10), (90, 0.17), (100, 0.12), (100, 0.0), (110, -0.09), (110, -0.05), (120, 0.03), (120, 0.0))]}},
    {"swing": 0}, {"top": SWAY})

prop("stool", 48, 0.4, {"red": ramp("red"), "blue": ramp("blue")}, {
    "seat": part("blue", {"box": {"c": [0, 0.44, 0], "half": [0.20, 0.03, 0.18], "round": 0.02}}),
    "legs": part("blue", *[tube(0.035, (x * 0.8, 0.42, z), (x * 0.95, 0.2, z), (x * 1.1, 0.02, z)) for x in (-0.2, 0.2) for z in (-0.13, 0.13)]),
    "bar": part("blue", {"box": {"c": [0, 0.20, 0.13], "half": [0.18, 0.02, 0.02]}}),
})

prop("table", 48, 0.5, {"steel": ramp("chrome"), "glass": ramp("glass")}, {
    "top": part("steel", {"box": {"c": [0, 0.60, 0], "half": [0.32, 0.025, 0.22], "round": 0.01}}),
    "legs": part("steel", *[tube(0.028, (x * 0.7, 0.58, 0.1), (x * 0.9, 0.3, 0.1), (x, 0.02, 0.1)) for x in (-0.26, 0.26)]),
    "coffee": part("glass", *[{"cylinder": {"a": [x, 0.63, 0.05], "b": [x, 0.78, 0.05], "r": 0.05}} for x in (-0.13, 0.14)], line=True),
})

rng = random.Random(4)
leaves = [tube([0.045, 0.012], (0, 0.32, 0), (rng.uniform(-.16, .16), rng.uniform(.6, .8), rng.uniform(-.1, .1)),
               (rng.uniform(-.45, .45), rng.uniform(.55, 1.05), rng.uniform(-.1, .15))) for _ in range(13)]
prop("plant", 48, 0.6, {"leaf": ramp("leaf"), "clay": ramp("clay")}, {
    "pot": part("clay", {"cone": {"a": [0, 0.08, 0], "b": [0, 0.28, 0], "r": [0.13, 0.17]}}),
    "leaves": part("leaf", *leaves, line=True),
})

# ---- tiles: 26 px = 1 unit, the same density as the characters. Alpha holds height, which the shader turns into pixel relief.
def tile(name, w, h, base):
    im = Image.new("RGBA", (w, h), (*base, 128))
    return im, ImageDraw.Draw(im), random.Random(name)


def shade(c, k):
    return tuple(max(0, min(255, round(v * k))) for v in c)


def speckle(im, rng, amount, k=0.12, dh=14):
    px = im.load()
    for _ in range(int(im.width * im.height * amount)):
        x, y = rng.randrange(im.width), rng.randrange(im.height)
        r, g, b, a = px[x, y]
        f = 1 + rng.choice((-1, 1)) * rng.uniform(k / 2, k)
        px[x, y] = (*shade((r, g, b), f), max(1, min(255, a + rng.randint(-dh, dh))))


im, d, rng = tile("brick", 96, 96, (52, 44, 46))
for row in range(16):
    for col in range(-1, 9):
        x, y = col * 12 + (6 if row % 2 else 0), row * 6
        c = shade(rng.choice(((122, 74, 62), (110, 66, 58), (134, 84, 66), (98, 62, 58))), rng.uniform(.88, 1.08))
        d.rectangle((x, y, x + 10, y + 4), fill=(*c, 190))
        d.line((x, y, x + 10, y), fill=(*shade(c, 1.18), 200))
        d.line((x, y + 4, x + 10, y + 4), fill=(*shade(c, .78), 170))
im.paste(im.crop((0, 0, 6, 96)), (0, 0)); speckle(im, rng, .12); im.save(TILES / "brick.png")

im, d, rng = tile("plaster", 96, 96, (118, 122, 104))
for _ in range(26):
    x, y, w, h = rng.randrange(96), rng.randrange(96), rng.randint(3, 16), rng.randint(2, 9)
    d.rectangle((x, y, x + w, y + h), fill=(*shade((118, 122, 104), rng.uniform(.84, 1.08)), rng.randint(110, 145)))
for _ in range(7):
    x = rng.randrange(96)
    d.line((x, 0, x, rng.randint(14, 70)), fill=(*shade((118, 122, 104), .72), 118))
speckle(im, rng, .15); im.save(TILES / "plaster.png")

im, d, rng = tile("shutter", 32, 48, (78, 88, 96))
for y in range(0, 48, 6):
    for i, (k, h) in enumerate(((1.25, 200), (1.08, 180), (.96, 150), (.86, 125), (.72, 95), (.48, 60))):
        d.line((0, y + i, 32, y + i), fill=(*shade((78, 88, 96), k), h))
speckle(im, rng, .10); im.save(TILES / "shutter.png")

im, d, rng = tile("asphalt", 128, 128, (58, 60, 68))
speckle(im, rng, 1.1, .22, 34)
for _ in range(5):
    x, y = rng.randrange(128), rng.randrange(128)
    for _ in range(26):
        im.putpixel((x % 128, y % 128), (34, 35, 42, 80)); x += rng.choice((0, 1, 1)); y += rng.choice((-1, 0, 1))
im.save(TILES / "asphalt.png")

im, d, rng = tile("paving", 104, 104, (62, 60, 64))
for gx in range(8):
    for gy in range(8):
        c = shade((112, 104, 100), rng.uniform(.82, 1.08))
        d.rectangle((gx * 13, gy * 13, gx * 13 + 11, gy * 13 + 11), fill=(*c, 170 + rng.randint(-12, 12)))
        d.line((gx * 13, gy * 13, gx * 13 + 11, gy * 13), fill=(*shade(c, 1.13), 180))
speckle(im, rng, .2); im.save(TILES / "paving.png")

im, d, rng = tile("tin", 24, 24, (92, 104, 104))
for x in range(0, 24, 6):
    for i, (k, h) in enumerate(((.62, 70), (.85, 120), (1.1, 180), (1.28, 210), (1.05, 170), (.8, 110))):
        d.line((x + i, 0, x + i, 24), fill=(*shade((92, 104, 104), k), h))
speckle(im, rng, .14, .3); im.save(TILES / "tin.png")

# City backdrops: dark blocks, few lit windows (alpha is coverage here, windows go to a separate glow picture).
for n, (w, h, body, lit, seed) in enumerate(((420, 190, (22, 28, 44), .16, 3), (420, 230, (15, 20, 34), .10, 8))):
    rng = random.Random(seed)
    city, glow = Image.new("RGBA", (w, h)), Image.new("RGB", (w, h))
    dc, dg, x = ImageDraw.Draw(city), ImageDraw.Draw(glow), 0
    while x < w:
        bw, bh = rng.randint(26, 58), rng.randint(int(h * .4), int(h * .92))
        c = shade(body, rng.uniform(.8, 1.2))
        dc.rectangle((x, h - bh, x + bw, h), fill=(*c, 255))
        dc.line((x, h - bh, x + bw, h - bh), fill=(*shade(c, 1.5), 255))
        if rng.random() < .6:
            tx = x + rng.randint(4, bw - 10)
            dc.rectangle((tx, h - bh - 9, tx + 8, h - bh - 3), fill=(*shade(c, .9), 255))
            dc.line((tx + 1, h - bh - 3, tx + 1, h - bh), fill=(*c, 255)); dc.line((tx + 7, h - bh - 3, tx + 7, h - bh), fill=(*c, 255))
        for wy in range(h - bh + 6, h - 4, 11):
            for wx in range(x + 4, x + bw - 6, 9):
                on = rng.random() < lit
                col = rng.choice(((255, 176, 92), (255, 205, 130), (150, 200, 235))) if on else shade(c, .6)
                dc.rectangle((wx, wy, wx + 4, wy + 5), fill=(*col, 255))
                if on:
                    dg.rectangle((wx, wy, wx + 4, wy + 5), fill=shade(col, rng.uniform(.35, .9)))
        x += bw + rng.randint(-2, 7)
    city.save(TILES / f"city{n}.png"); glow.save(TILES / f"city{n}_glow.png")
