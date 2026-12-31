"""Turns a described look into a pixel character sheet, using SpriteKiln (MIT). Runs on the CPU in a few seconds.

    uv run --with pyyaml python art/cast.py looks.json out_folder
looks.json maps a sheet name to a look, for example {"me": {"top": "#2f5d8a", "hair": "long"}}.
"""
import copy
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import yaml

HERE = Path(__file__).parent
BASE = yaml.safe_load((HERE / "side_template.yaml").read_text())
SPRITEKILN = ["uvx", "--from", "spritekiln[fast]==0.4.0", "spritekiln"]

SKIN = {
    "light": ["#1c0f10", "#5a342c", "#965d49", "#c78d6c", "#e2b08c", "#efc9a6"],
    "tan": ["#1c0f10", "#4b2a24", "#7d4a38", "#a86f51", "#c58d69", "#d6a582"],
    "brown": ["#150b0b", "#371d18", "#5c3427", "#7f4d38", "#9c654a", "#b27c5e"],
    "dark": ["#0f0808", "#26140f", "#40241b", "#5b3628", "#744a37", "#8a5d47"],
}
DEFAULT = {
    "skin": "tan", "hair": "short", "hair_color": "#23252f", "hat": "none", "hat_color": "#4d433e",
    "top": "#8e2d2b", "hood": False, "legs": "trousers", "legs_color": "#3a4152", "shoes": "#c3c2c0",
    "build": "slim", "hands": "bare", "cigarette": False,
}


def ramp(color):
    """Five tones around one colour: shadows lean to night blue, highlights to lamp light."""
    rgb = [int(color[i:i + 2], 16) for i in (1, 3, 5)]
    def tone(k, toward, amount):
        return "#" + "".join(f"{round(min(255, c * k) * (1 - amount) + t * amount):02x}" for c, t in zip(rgb, toward))
    night, lamp = (12, 9, 26), (255, 214, 160)
    return [tone(.14, night, .5), tone(.40, night, .22), tone(.70, night, .08), tone(1, night, 0), tone(1.18, lamp, .13)]


STEP = "[0.13, 0.17*pos(-sin(p + 0.3)), 0.02 + 0.24*cos(p)]"
STAND = {"foot_L": [0.13, 0, 0.07], "foot_R": [0.13, 0, -0.06]}
REST = {"hand_L": [0.29, 0.03, 0.05], "hand_R": [0.29, 0.03, 0.07]}
GUARD = {"foot_L": [0.13, 0, 0.22], "foot_R": [0.13, 0, -0.18], "hand_L": [0.16, 0.60, 0.30], "hand_R": [0.16, 0.58, 0.20]}
HOLD = {"foot_L": [0.14, 0, 0.18], "foot_R": [0.14, 0, -0.14], "hand_L": [0.14, 0.55, 0.36], "hand_R": [0.14, 0.53, 0.32]}


def loop(frames, ms, **channels):
    return {"frames": frames, "ms": ms, "channels": channels}


def moves():
    """Every character can do every move. Few held poses, uneven timing: that is what reads as hand-drawn."""
    run = BASE["animations"]["run"]
    return {
        "idle": loop(6, 170, **STAND, bob="-0.01 + 0.012*sin(p)", squash="1 + 0.012*sin(p)", head_pitch="-0.03*sin(p - 0.5)",
                     hand_L="[0.29, 0.03 + 0.01*sin(p - 0.6), 0.05]", hand_R="[0.29, 0.03 + 0.01*sin(p - 0.6), 0.07]"),
        "talk": loop(6, 140, **STAND, bob="-0.01 + 0.012*sin(p)", lean=0.07, head_pitch="0.02 + 0.07*sin(2*p)",
                     hand_L=[0.30, 0.02, 0.06], hand_R="[0.22, 0.30 + 0.07*sin(p), 0.26 + 0.05*cos(p)]"),
        "walk": loop(8, 100, lean=0.08, bob="-0.03 - 0.022*cos(2*p)", twist="0.10*cos(p)", head_pitch="0.03*sin(2*p)",
                     foot_L=STEP, foot_R="[0.13, 0.17*pos(sin(p + 0.3)), 0.02 - 0.24*cos(p)]",
                     pitch_foot_L="0.55*pos(-sin(p + 0.8))", pitch_foot_R="0.55*pos(sin(p + 0.8))",
                     hand_L="[0.29, 0.05, 0.05 - 0.15*cos(p)]", hand_R="[0.29, 0.05, 0.05 + 0.15*cos(p)]"),
        "run": {**run, "channels": {k: v for k, v in run["channels"].items() if k != "coat"}},
        "wave": loop(6, 120, **STAND, lean=-0.02, head_pitch=-0.05, hand_L=[0.29, 0.03, 0.05],
                     hand_R="[0.30, 0.92, 0.20 + 0.10*sin(p)]"),
        "cheer": loop(6, 100, foot_L=[0.14, 0, 0.12], foot_R=[0.14, 0, -0.10], bob="-0.04 + 0.05*sin(p)", lean=-0.05, head_pitch=-0.15,
                      hand_L="[0.26, 0.92 + 0.05*sin(p), 0.12]", hand_R="[0.26, 0.94 + 0.05*sin(p - 0.4), 0.16]"),
        "guard": loop(4, 140, **GUARD, bob="-0.06 + 0.02*sin(p)", lean=0.12),
        "pads": loop(4, 160, **HOLD, bob="-0.06 + 0.012*sin(p)", lean=0.10),
        "jab": {"loop": False, "keys": [
            {"ms": 70, "set": GUARD | {"bob": -0.09, "lean": 0.02, "twist": -0.25}},
            {"ms": 60, "event": "hit", "set": GUARD | {"root": [0, 0, 0.08], "bob": -0.07, "lean": 0.24, "twist": 0.4, "hand_L": [0.05, 0.56, 0.62]}},
            {"ms": 90, "set": GUARD | {"root": [0, 0, 0.07], "bob": -0.07, "lean": 0.22, "twist": 0.35, "hand_L": [0.06, 0.56, 0.58]}},
            {"ms": 90, "set": GUARD | {"bob": -0.06, "lean": 0.12}}]},
        "cross": {"loop": False, "keys": [
            {"ms": 90, "set": GUARD | {"bob": -0.10, "lean": 0.0, "twist": 0.4, "hand_R": [0.18, 0.52, 0.06]}},
            {"ms": 60, "event": "hit", "set": GUARD | {"root": [0, 0, 0.12], "bob": -0.10, "lean": 0.34, "twist": -0.6, "pitch_foot_R": 0.6, "hand_R": [0.02, 0.56, 0.66]}},
            {"ms": 110, "set": GUARD | {"root": [0, 0, 0.12], "bob": -0.10, "lean": 0.32, "twist": -0.55, "pitch_foot_R": 0.6, "hand_R": [0.03, 0.56, 0.62]}},
            {"ms": 110, "set": GUARD | {"bob": -0.06, "lean": 0.12}}]},
        "catch": {"loop": False, "keys": [
            {"ms": 60, "set": HOLD | {"root": [0, 0, -0.05], "bob": -0.08, "lean": -0.06, "hand_L": [0.14, 0.54, 0.24], "hand_R": [0.14, 0.52, 0.22]}},
            {"ms": 90, "set": HOLD | {"root": [0, 0, -0.03], "bob": -0.07, "lean": 0.0, "hand_L": [0.14, 0.55, 0.30], "hand_R": [0.14, 0.53, 0.27]}},
            {"ms": 90, "set": HOLD | {"bob": -0.06, "lean": 0.08}}]},
    }


def ball(c, r, rot=(0, 0, 0)):
    return {"ellipsoid": {"c": list(c), "r": list(r), "rot": list(rot)}}


def cone(a, b, r):
    return {"cone": {"a": a, "b": b, "r": r}}


def part(material, space, *prims, **extra):
    return {"material": material, "space": space, "blend": 0.03, "prims": list(prims), **extra}


HAIR = {
    "short": [ball((0, .215, -.025), (.162, .118, .165)), ball((0, .13, -.10), (.150, .10, .075)), ball((0, .27, .085), (.12, .055, .085), (.35, 0, 0))],
    "long": [ball((0, .215, -.025), (.168, .122, .170)), ball((0, .06, -.11), (.155, .20, .085)), ball((0, -.13, -.13), (.125, .15, .06)), ball((0, .27, .085), (.12, .05, .08), (.35, 0, 0))],
    "thin": [ball((0, .13, -.09), (.155, .09, .085)), ball((0, .17, 0), (.157, .05, .06))],
    "none": [],
}


def spec_for(name, look):
    look = DEFAULT | look
    s = copy.deepcopy(BASE)
    s["name"], s["palette"] = name, "palette.yaml"
    s["brief"] = {"summary": name, "head": "small neutral head, two-pixel eye, no nose"}
    s["bones"]["head"]["scale"] = 1.08
    s["use"] = [u for u in s["use"] if u["kit"] == "head"]
    for gone in ("coat", "smear"):
        s["parts"].pop(gone)
    for gone in ("fxspace", "coatbase"):
        s["bones"].pop(gone)
    s["channels"] = {k: v for k, v in s["channels"].items() if not k.startswith(("smear", "sword", "coat"))}
    s["materials"] = {m: {"ramp": m} for m in ("hair", "hat", "top", "legs", "shoe", "white", "pad")} | {
        "skin": {"ramp": "skin", "gamma": 0.8},
        "ink": {"ramp": "ink", "emissive": True, "band": 0, "outline": False},
        "ember": {"ramp": "ember", "emissive": True, "band": 1, "outline": False}}
    palette = {"skin": SKIN[look["skin"]], "ink": ["#08080d"], "hair": ramp(look["hair_color"]), "hat": ramp(look["hat_color"]),
               "top": ramp(look["top"]), "legs": ramp(look["legs_color"]), "shoe": ramp(look["shoes"]), "white": ramp("#c3c2c0"),
               "pad": ramp("#c23a34"), "ember": ["#5a1406", "#ff5a1a", "#ffa040", "#ffe0a0"]}

    p, stout = s["parts"], 0.02 if look["build"] == "stout" else 0
    p["torso"]["material"] = p["arm_L"]["material"] = "top"
    for prim, r in zip(p["torso"]["prims"], ([.19, .13, .14], [.18, .16, .13])):
        prim["ellipsoid"]["r"] = [r[0] + stout, r[1] + stout, r[2] + 2 * stout]
    p["belt"] = part("top", "pelvis", {"cylinder": {"a": [0, -0.03, 0], "b": [0, 0.05, 0], "r": 0.205 + stout, "round": 0.02}})
    p["collar"] = part("top", "pelvis", {"torus": {"c": [0, .61, 0], "R": .10, "r": .045, "rot": [.35, 0, 0]}},
                       *([ball((0, .62, -.13), (.15, .10, .10), (.5, 0, 0))] if look["hood"] else []), line=True)
    if look["legs"] == "shorts":
        p["shorts_L"] = {"material": "legs", "blend": 0.03, "prims": [
            cone("@hip_L", {"between": ["@hip_L", "@knee_L"], "t": 0.95}, [.115, .115])]}
        p["leg_L"] = {"material": "skin", "blend": 0.03, "prims": [
            cone("@hip_L", "@knee_L", [.085, .068]), cone("@knee_L", "@ankle_L", [.075, .048])]}
    else:
        p["leg_L"]["material"] = "legs"
        p["leg_L"]["prims"][1]["cone"]["r"] = [0.08, 0.07]
    p["boot_L"]["material"] = "shoe"
    p["boot_L"]["prims"][0]["cone"]["a"] = [0, 0.03, 0]
    if look["hands"] == "wraps":
        p["hand_L"] = part("white", "wrist_L", {"sphere": {"c": [0, 0, .04], "r": .062}})
    elif look["hands"] == "pads":
        p["pad_L"] = part("pad", "wrist_L", {"box": {"c": [0, .03, .07], "half": [.10, .13, .045], "round": .04}})
        p["padface_L"] = part("white", "wrist_L", {"box": {"c": [0, .03, .115], "half": [.04, .05, .015], "round": .012}})
    if HAIR[look["hair"]]:
        p["hair"] = part("hair", "head", *HAIR[look["hair"]])
    if look["hat"] == "cap":
        p["hat"] = part("hat", "head", ball((0, .255, -.01), (.175, .085, .185), (.12, 0, 0)), ball((0, .225, .165), (.11, .025, .09), (.2, 0, 0)), line=True)
    elif look["hat"] == "conical":
        p["hat"] = part("hat", "head", {"revolve": {"c": [0, .22, 0], "rot": [.06, 0, 0], "profile": {
            "polygon": [[-.31, 0], [.31, 0], [.02, .22], [-.02, .22]]}}}, line=True)
    if look["cigarette"]:
        p["cigarette"] = part("white", "head", cone([-.03, .02, .14], [-.03, .01, .23], [.016, .016]), min_cover=1, priority=2)
        p["ember"] = part("ember", "head", {"sphere": {"c": [-.03, .01, .25], "r": .024}}, min_cover=1, priority=3)
    s["animations"] = moves()
    return s, {"ramps": palette}


def make(name, look, to):
    to.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        folder = Path(folder)
        spec, palette = spec_for(name, look)
        (folder / "palette.yaml").write_text(yaml.safe_dump(palette))
        (folder / f"{name}.yaml").write_text(yaml.safe_dump(spec, sort_keys=False, width=140))
        done = subprocess.run([*SPRITEKILN, "render", f"{name}.yaml", "-o", "out"], cwd=folder, capture_output=True, text=True)
        if done.returncode:
            raise SystemExit(f"could not draw {name}: {(done.stdout + done.stderr)[-1500:]}")
        found = next(folder.glob(f"out/**/{name}.json")).parent
        for kind in (".json", ".png", "_normal.png", "_emissive.png"):
            shutil.copy(found / f"{name}{kind}", to / f"{name}{kind}")


if __name__ == "__main__":
    for sheet, wanted in json.loads(Path(sys.argv[1]).read_text()).items():
        make(sheet, wanted, Path(sys.argv[2]))
        print(f"drew {sheet}", flush=True)
