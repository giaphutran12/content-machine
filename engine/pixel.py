"""Pixel scenes: a short written scene in, a finished pixel-art film out.

The scene file is checked first. Godot then plays it and records every frame, and FFmpeg adds the sound.
"""

import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from PIL import ImageFont
from sources import digest, ff, read, require, save

HOME = Path(__file__).resolve().parent.parent / "pixel"
FONT = HOME / "assets/fonts/VT323.ttf"
FPS = 30
SHAPES = {"4x5": (1080, 1350), "9x16": (1080, 1920), "16x9": (1920, 1080)}
STREET = 7.0  # people stay within this many steps left or right of the bulb
BUILT_IN = ("fighter", "coach", "auntie")
COLORS = ("#ffb45a", "#7fc4ff", "#b9e08a", "#f59ab5")
PLACES, WEATHER, SHOTS = ("gym", "cafe"), ("rain", "clear"), ("talk", "close", "follow")
MOVES = ("wave", "cheer", "guard", "pads", "jab", "cross")
STEPS = {
    "say": {"who", "text", "voice", "shot", "cut"},
    "walk": {"who", "to", "shot", "cut"},
    "run": {"who", "to", "shot", "cut"},
    "turn": {"who", "faces", "shot", "cut"},
    "act": {"who", "move", "seconds", "shot", "cut"},
    "wait": {"who", "seconds", "shot", "cut"},
}
LOOK = {
    "skin": ("light", "tan", "brown", "dark"), "hair": ("short", "long", "thin", "none"),
    "hat": ("none", "cap", "conical"), "legs": ("trousers", "shorts"), "build": ("slim", "stout"),
    "hands": ("bare", "wraps", "pads"), "hood": bool, "cigarette": bool,
    "hair_color": "color", "hat_color": "color", "top": "color", "legs_color": "color", "shoes": "color",
}


def fields(thing, allowed, needed, where):
    require(isinstance(thing, dict), f"{where} must be an object")
    extra, lacking = set(thing) - set(allowed), set(needed) - set(thing)
    require(not extra, f"{where} has unknown {', '.join(sorted(extra))}")
    require(not lacking, f"{where} needs {', '.join(sorted(lacking))}")


def one_of(value, options, where):
    require(value in options, f"{where} must be one of {', '.join(options)}")
    return value


def number(value, low, high, where):
    require(isinstance(value, (int, float)) and not isinstance(value, bool) and low <= value <= high,
            f"{where} must be a number from {low} to {high}")
    return float(value)


def color(value, where):
    ok = isinstance(value, str) and len(value) == 7 and value[0] == "#"
    require(ok and all(c in "0123456789abcdefABCDEF" for c in value[1:]), f"{where} must look like #8e2d2b")
    return value


def words(text, longest, where):
    require(isinstance(text, str) and text.strip() and "\n" not in text, f"{where} must be one line of text")
    require(len(text) <= longest, f"{where} is {len(text)} letters, the most is {longest}. Split it")
    font = ImageFont.truetype(str(FONT), 16)
    blank = bytes(font.getmask("\U0010fffd"))
    lost = sorted({c for c in text if not c.isspace() and bytes(font.getmask(c)) == blank})
    require(not lost, f"{where}: the pixel font cannot draw {' '.join(lost)}")
    return text.strip()


def seconds_of(path):
    return float(subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)]))


def frame_size(path):
    seen = subprocess.check_output(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=width,height",
                                    "-of", "csv=p=0:s=x", str(path)], text=True)
    return tuple(int(n) for n in seen.strip().split("x")[:2])


def check_look(look, where):
    fields(look, LOOK, (), where)
    for key, value in look.items():
        kind, spot = LOOK[key], f"{where}.{key}"
        if kind == "color":
            color(value, spot)
        elif kind is bool:
            require(isinstance(value, bool), f"{spot} must be true or false")
        else:
            one_of(value, kind, spot)


def check_person(person, i):
    where = f"cast {i + 1}"
    fields(person, {"name", "sheet", "look", "color", "at", "faces"}, {"name", "at"}, where)
    require(("sheet" in person) != ("look" in person), f"{where} needs either a sheet or a look")
    if "look" in person:
        check_look(person["look"], f"{where} look")
    else:
        one_of(person["sheet"], BUILT_IN, f"{where} sheet")
    return person | {
        "name": words(person["name"], 18, f"{where} name"),
        "color": color(person.get("color", COLORS[i % len(COLORS)]), f"{where} color"),
        "at": number(person["at"], -STREET, STREET, f"{where} at"),
        "faces": one_of(person.get("faces", "right"), ("left", "right"), f"{where} faces"),
    }


def check_step(step, i, folder, names):
    where = f"step {i + 1}"
    require(isinstance(step, dict) and step.get("do") in STEPS, f"{where} must do one of {', '.join(STEPS)}")
    do = step["do"]
    needed = {"say": {"who", "text"}, "walk": {"who", "to"}, "run": {"who", "to"}, "turn": {"who", "faces"},
              "act": {"who", "move"}, "wait": {"seconds"}}[do]
    fields(step, STEPS[do] | {"do"}, needed, where)
    done = step | {"index": i}
    if "who" in step:
        one_of(step["who"], names, f"{where} who")
    if "shot" in step:
        one_of(step["shot"], SHOTS, f"{where} shot")
    require(isinstance(step.get("cut", False), bool), f"{where} cut must be true or false")
    if do == "say":
        done["text"] = words(step["text"], 90, f"{where} text")
        done["typing"] = max(0.4, len(done["text"]) / 28)
        done["seconds"] = done["typing"] + max(1.1, len(done["text"]) / 24)
        if "voice" in step:
            voice = (folder / step["voice"]).resolve()
            require(voice.is_file(), f"{where}: no voice file at {voice}")
            length = seconds_of(voice)
            require(0.2 <= length <= 20, f"{where}: a voice line runs 0.2 to 20 seconds, this is {length:.1f}")
            done |= {"voice": str(voice), "typing": length * 0.92, "seconds": length + 0.45}
    elif do in ("walk", "run"):
        done["to"] = number(step["to"], -STREET, STREET, f"{where} to")
    elif do == "turn":
        one_of(step["faces"], ("left", "right"), f"{where} faces")
    elif do == "act":
        one_of(step["move"], MOVES, f"{where} move")
        done["seconds"] = number(step.get("seconds", 0.35 if step["move"] in ("jab", "cross") else 1.2), 0, 20, f"{where} seconds")
    else:
        done["seconds"] = number(step["seconds"], 0.1, 20, f"{where} seconds")
    return done


def check_scene(scene, folder):
    """Returns the scene with every default filled in, or stops with the exact line to fix."""
    fields(scene, {"place", "weather", "sign", "cast", "steps"}, {"cast", "steps"}, "scene")
    require(isinstance(scene["cast"], list) and 1 <= len(scene["cast"]) <= 4, "a scene has 1 to 4 people")
    require(isinstance(scene["steps"], list) and 1 <= len(scene["steps"]) <= 80, "a scene has 1 to 80 steps")
    cast = [check_person(p, i) for i, p in enumerate(scene["cast"])]
    names = [p["name"] for p in cast]
    require(len(set(names)) == len(names), "two people share a name")
    steps = [check_step(s, i, folder, names) for i, s in enumerate(scene["steps"])]
    steps[0].setdefault("shot", "follow" if steps[0]["do"] in ("walk", "run") else "talk")
    voiced = [bool(s.get("voice")) for s in steps if s["do"] == "say"]
    require(all(voiced) or not any(voiced), "give every line a voice file, or none")
    return {
        "place": one_of(scene.get("place", "gym"), PLACES, "place"),
        "weather": one_of(scene.get("weather", "rain"), WEATHER, "weather"),
        "sign": words(scene["sign"], 20, "sign") if scene.get("sign") else "",
        "cast": cast, "steps": steps,
    }


def engine():
    cached = Path(os.getenv("PIXEL_ENGINE_HOME", Path.home() / ".cache/content-machine/godot-4.8")) / "godot"
    found = os.getenv("GODOT") or (str(cached.resolve()) if cached.exists() else shutil.which("godot"))
    require(found, "no pixel engine. Run: sh scripts/get-pixel-engine.sh")
    version = subprocess.run([found, "--version"], capture_output=True, text=True).stdout.strip()
    require(version.startswith("4.8"), f"pixel scenes need Godot 4.8, found {version or 'nothing'}")
    return found


def screen():
    """A Linux server has no screen, so give Godot a virtual one."""
    if sys.platform.startswith("linux") and not os.getenv("DISPLAY"):
        require(shutil.which("xvfb-run"), "no virtual screen. Run: sh scripts/get-pixel-engine.sh")
        return ["xvfb-run", "-a", "-s", "-screen 0 1920x1920x24"]
    return []


def out_of_the_way():
    """On a Mac, Godot jumps to the front when it starts. This small helper keeps it in the background.

    It is built once with Apple's command line tools. Without them the film still renders, in plain view.
    """
    if sys.platform != "darwin" or subprocess.run(["xcode-select", "-p"], capture_output=True).returncode:
        return {}
    source = HOME.parent / "scripts/stay-back.m"
    helper = Path.home() / f".cache/content-machine/stay-back-{digest(source)[:12]}.dylib"
    if not helper.is_file():
        helper.parent.mkdir(parents=True, exist_ok=True)
        fresh = helper.with_suffix(f".{os.getpid()}")
        built = subprocess.run(["clang", "-dynamiclib", "-fobjc-arc", "-framework", "AppKit", "-o", str(fresh), str(source)],
                               capture_output=True)
        if built.returncode:
            return {}
        fresh.replace(helper)
    return {"DYLD_INSERT_LIBRARIES": str(helper)}


def godot(project, *args, log, wrap=()):
    done = subprocess.run([*wrap, engine(), "--path", str(project), *map(str, args)], capture_output=True, text=True,
                          env=os.environ | out_of_the_way())
    text = done.stdout + done.stderr
    with log.open("a") as f:
        f.write(text)
    broken = [line for line in text.splitlines() if line.startswith("SCRIPT ERROR")]
    require(done.returncode == 0 and not broken, f"Godot failed. {broken[0] if broken else ''}".strip())


def draw_cast(scene, work):
    """Built-in people ship with the project. A described look is drawn once here."""
    looks = {f"person{i}": p["look"] for i, p in enumerate(scene["cast"]) if "look" in p}
    if looks:
        require(shutil.which("uv"), "drawing your own characters needs uv: https://docs.astral.sh/uv")
        save(work / "looks.json", looks)
        done = subprocess.run(
            ["uv", "run", "-q", "--no-project", "--with", "pyyaml", "python", str(HOME / "art/cast.py"),
             str(work / "looks.json"), str(work / "sheets")], capture_output=True, text=True)
        require(done.returncode == 0, f"could not draw the cast: {done.stderr.strip()[-600:]}")
    for i, person in enumerate(scene["cast"]):
        if "look" in person:
            person["sheet"] = str(work / "sheets" / f"person{i}")


def studio(shape, work, size):
    """The same project, linked, with this film's frame size. The window stays small: a tall film does not fit on a laptop."""
    project = work / f"project-{shape}"
    project.mkdir()
    for item in HOME.iterdir():
        (project / item.name).symlink_to(item)
    (project / "override.cfg").write_text(
        f"[display]\nwindow/size/viewport_width={size[0]}\nwindow/size/viewport_height={size[1]}\n"
        "window/size/window_width_override=480\nwindow/size/window_height_override=480\n"
        # Off the desktop and never focused, so whoever is using the computer can keep working.
        "window/size/no_focus=true\nwindow/size/borderless=true\n"
        "window/size/initial_position_type=0\nwindow/size/initial_position=Vector2i(-6000, -6000)\n"
        'window/stretch/mode="viewport"\nwindow/stretch/aspect="ignore"\n')
    return project


def record(scene_file, shape, work, log, size):
    raw, times = work / f"{shape}.avi", work / f"{shape}.json"
    godot(studio(shape, work, size), "res://scenes/cutscene.tscn", "--fixed-fps", FPS, "--disable-vsync",
          "--write-movie", raw, "--", f"--scene={scene_file}", f"--log={times}", log=log, wrap=screen())
    require(raw.is_file() and times.is_file(), "Godot recorded nothing")
    require(frame_size(raw) == size, f"Godot recorded {frame_size(raw)}, wanted {size}")
    return raw, read(times)


def loudness(path):
    seen = subprocess.run(["ffmpeg", "-nostdin", "-i", str(path), "-af", "ebur128=peak=true", "-f", "null", "-"], capture_output=True, text=True).stderr
    summary = seen[seen.rindex("Summary:"):]
    return float(summary.split("I:")[1].split()[0]), float(summary.split("Peak:")[1].split()[0])


def sound(times, scene, mix):
    """Rain under the voices. With voices the film is mastered to -14 LUFS; rain alone stays quiet."""
    length = times["seconds"]
    voices = [(s["at"], scene["steps"][int(s["step"])].get("voice")) for s in times["spoken"]]
    voices = [(at, path) for at, path in voices if path]
    rain = "0.05" if scene["weather"] == "rain" else "0.008"
    inputs = ["-f", "lavfi", "-t", length, "-i", f"anoisesrc=color=pink:amplitude={rain}:sample_rate=48000:seed=7"]
    graph = [f"[0:a]highpass=f=350,lowpass=f=6500,afade=t=in:d=0.4,afade=t=out:st={max(0, length - 0.8):.3f}:d=0.8[bed]"]
    for i, (at, path) in enumerate(voices, 1):
        inputs += ["-i", path]
        graph.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=mono,adelay={round(at * 1000)}[v{i}]")
    names = "".join(f"[v{i}]" for i in range(1, len(voices) + 1))
    graph.append(f"[bed]{names}amix=inputs={len(voices) + 1}:normalize=0:duration=first[a]")
    ff(*inputs, "-filter_complex", ";".join(graph), "-map", "[a]", "-ac", "2", "-c:a", "pcm_f32le", mix)
    if not voices:
        return False
    for _ in range(3):  # the limiter takes a little back, so measure and correct again
        level, _peak = loudness(mix)
        if abs(level + 14) < 0.3:
            break
        louder = mix.with_suffix(".next.wav")
        ff("-i", mix, "-af", f"volume={-14 - level:.2f}dB,alimiter=limit=0.8:level=false", "-c:a", "pcm_f32le", louder)
        louder.replace(mix)
    return True


def finish(raw, times, scene, target):
    """Adds the sound, then reads the file back."""
    length, mix = times["seconds"], raw.with_suffix(".wav")
    voiced = sound(times, scene, mix)
    ff("-i", raw, "-i", mix, "-map", "0:v", "-map", "1:a", "-c:v", "libx264", "-preset", "medium", "-crf", "17",
       "-pix_fmt", "yuv420p", "-r", FPS, "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", target)
    if voiced:
        level, peak = loudness(target)
        require(abs(level + 14) <= 1 and peak <= -1, f"{target.name} came out at {level} LUFS, peak {peak} dB")
    require(abs(seconds_of(target) - length) < 0.35, f"{target.name} is the wrong length")
    faults = subprocess.run(["ffmpeg", "-nostdin", "-i", str(target), "-vf", "blackdetect=d=0.3:pix_th=0.04,freezedetect=n=0.0002:d=0.7",
                             "-an", "-f", "null", "-"], capture_output=True, text=True).stderr
    require("black_start" not in faults, f"{target.name} has black frames")
    require("freeze_start" not in faults, f"{target.name} freezes")


def make(scene_path, to, shapes, half=False):
    scene = check_scene(read(scene_path), scene_path.parent)
    require(not to.exists(), f"{to} already exists")
    engine()
    with tempfile.TemporaryDirectory(prefix="pixel-") as folder:
        work = Path(folder)
        log = work / "godot.log"
        try:
            draw_cast(scene, work)
            save(work / "scene.json", scene)
            if not (HOME / ".godot/imported").is_dir():
                print("First run: preparing the pixel project", flush=True)
                godot(HOME, "--headless", "--import", log=log)
            out = work / "out"
            out.mkdir()
            for shape in shapes:
                began = time.monotonic()
                size = tuple(n // 2 for n in SHAPES[shape]) if half else SHAPES[shape]
                size = tuple(n + n % 2 for n in size)
                raw, times = record(work / "scene.json", shape, work, log, size)
                target = out / f"pixel_{shape}.mp4"
                finish(raw, times, scene, target)
                raw.unlink()
                print(f"{target.name}: {times['seconds']:.1f} s of film in {time.monotonic() - began:.0f} s", flush=True)
            shutil.copy(scene_path, out / "scene.json")
            to.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(out, to)
        except ValueError:
            if log.is_file():
                kept = Path.cwd() / "pixel-godot.log"
                shutil.copy(log, kept)
                print(f"Engine log kept at {kept}", file=sys.stderr)
            raise
    print(f"Pixel scene ready: {to}", flush=True)
