"""Turns a page into finished pictures, a PDF or a film.

The page is ordinary HTML: CSS, SVG, canvas or three.js. It is drawn in a browser without a window, one frame at a time, and
stops with a reason when words are cut off, too small, too pale, or lie where an app puts its buttons. See docs/design.md.
"""

import functools
import http.server
import io
import json
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import numpy as np
from PIL import Image

from sources import ff, probe, require

HOME = Path(__file__).resolve().parents[1] / "design"
SHAPES = {"4x5": (1080, 1350), "9x16": (1080, 1920), "16x9": (1920, 1080), "1x1": (1080, 1080)}
# Where words may stand: left, top, right, bottom as parts of the frame. Apps cover the rest of a tall film with buttons and text.
SAFE_FILM = {"4x5": (0.05, 0.06, 0.95, 0.667), "9x16": (0.08, 0.15, 0.88, 0.667), "16x9": (0.04, 0.05, 0.96, 0.92), "1x1": (0.05, 0.05, 0.95, 0.85)}
SAFE_STILL = (0.04, 0.03, 0.96, 0.97)
FPS = 30
LOOK_EVERY = 0.25  # seconds between two looks at the words of a film
SMALLEST = 0.022  # of the short side: 24 px at 1080
PALEST = 3.0  # contrast between words and what lies behind them
READ = 0.22  # seconds a person needs for a word


class Files(http.server.SimpleHTTPRequestHandler):
    """The page's own folder, with the kit beside it under /kit/."""

    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".glb": "model/gltf-binary", ".woff2": "font/woff2"}

    def translate_path(self, path):
        if path.startswith("/kit/"):
            self.directory, keep = str(HOME), self.directory
            try:
                return super().translate_path(path)
            finally:
                self.directory = keep
        return super().translate_path(path)

    def do_GET(self):
        if self.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def log_message(self, *_):
        pass


def serve(folder, port=0):
    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Files, directory=str(folder)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def find(path):
    """A folder with index.html, an .html file, or the name of a starter."""
    starter = HOME / "starters" / path.name
    if not path.exists() and starter.is_dir():
        path = starter
    page = path / "index.html" if path.is_dir() else path
    names = ", ".join(sorted(p.name for p in (HOME / "starters").iterdir() if p.is_dir()))
    require(page.is_file() and page.suffix == ".html", f"no page at {path}. Starters: {names}")
    return page


def copy_starter(name, target):
    import shutil

    page = find(Path(name))
    require(page.is_relative_to(HOME / "starters"), f"{name} is not a starter")
    require(not target.exists(), f"{target} already exists")
    shutil.copytree(page.parent, target)
    print(f"Yours to change: {target / 'index.html'}")


def browser(play):
    light = ["--use-angle=metal"] if sys.platform == "darwin" else ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"]
    try:
        return play.chromium.launch(args=[*light, "--enable-gpu", "--ignore-gpu-blocklist", "--hide-scrollbars", "--force-color-profile=srgb"])
    except Exception as e:
        raise ValueError("the drawing browser did not start. Run: sh scripts/setup.sh\n" + str(e).splitlines()[0]) from e


class Stage:
    """One page, open at one shape."""

    def __init__(self, chrome, address, page, shape, draft):
        self.shape, (self.wide, self.tall) = shape, SHAPES[shape]
        self.troubles, self.behind = [], None
        self.context = chrome.new_context(viewport={"width": self.wide, "height": self.tall}, device_scale_factor=0.5 if draft else 1, reduced_motion="no-preference")
        self.page = self.context.new_page()
        self.page.on("console", lambda m: m.type == "error" and self.troubles.append(m.text[:300]))
        self.page.on("pageerror", lambda e: self.troubles.append(str(e)[:300]))
        self.page.on("response", lambda r: r.status >= 400 and self.troubles.append(f"missing file: {r.url.removeprefix(address)}"))
        # Nothing is fetched from outside: the same page gives the same picture next year, and nothing private leaves the computer.
        self.page.route(lambda url: not url.startswith((address, "data:", "blob:")), self._outside)
        self.page.add_init_script(path=str(Path(__file__).with_name("design-page.js")))
        self.page.goto(f"{address}/{page}?shape={shape}", wait_until="commit")
        self.page.evaluate("shape => { document.documentElement.dataset.shape = shape; }", shape)
        self._waited("studio.ready()", 180)
        self.page.evaluate("studio.go(0)")
        self.eye = self.context.new_cdp_session(self.page)
        self.sound()

    def _outside(self, route):
        self.troubles.append(f"asks the internet for {route.request.url[:120]}: save it beside the page")
        route.abort()

    def _waited(self, script, seconds):
        try:
            self.page.wait_for_function(f"() => {script}.then(() => true)", timeout=seconds * 1000)
        except Exception as e:
            self.sound()
            raise ValueError(f"the page never got ready: {str(e).splitlines()[0]}") from e

    def sound(self):
        require(not self.troubles, "the page has a fault:\n  " + "\n  ".join(dict.fromkeys(self.troubles)))

    def about(self):
        return self.page.evaluate("""() => { const d = document.documentElement.dataset; return {
            seconds: Number(d.seconds || 0), shapes: (d.shapes || "").split(/\\s+/).filter(Boolean), loudness: Number(d.loudness || -14), over: d.over !== undefined,
            slides: document.querySelectorAll(".slide").length,
            audio: [...document.querySelectorAll("audio")].map(a => ({src: new URL(a.src).pathname, at: Number(a.dataset.at || 0), volume: Number(a.dataset.volume || 1)})) }; }""")

    def go(self, seconds):
        self.page.evaluate("ms => studio.go(ms)", seconds * 1000)
        self.sound()

    def shot(self):
        import base64

        return base64.b64decode(self.eye.send("Page.captureScreenshot", {"format": "png", "optimizeForSpeed": True})["data"])

    def slide(self, number):
        self.page.evaluate("n => document.querySelectorAll('.slide').forEach((s, i) => { s.style.display = i === n ? '' : 'none'; })", number)

    def seen(self):
        """The picture as numbers, laid over the clip when there is one."""
        page = Image.open(io.BytesIO(self.shot())).convert("RGBA")
        if self.behind:
            page = Image.alpha_composite(self.behind.resize(page.size), page)
        return np.asarray(page.convert("RGB"), dtype=np.float32) / 255

    def words(self):
        return self.page.evaluate("studio.words()")

    def contrast(self, words):
        """How far each piece of text stands out from what is behind it, measured in the picture itself."""
        if not words:
            return []
        inked = self.seen()
        self.page.evaluate("studio.hideWords(true)")
        bare = self.seen()
        self.page.evaluate("studio.hideWords(false)")
        zoom, out = inked.shape[1] / self.wide, []
        for w in words:
            worst = []
            for line in w["lines"]:
                box = np.s_[max(0, int(line["y"] * zoom)) : int(line["b"] * zoom) + 1, max(0, int(line["x"] * zoom)) : int(line["r"] * zoom) + 1]
                worst.append(stand_out(inked[box], bare[box]))
            out.append(min(worst))
        return out

    def close(self):
        self.context.close()


def clip_frame(clip, at, wide, tall):
    """What the clip shows at this moment, cropped the way the film crops it."""
    fit = f"scale={wide}:{tall}:force_original_aspect_ratio=increase,crop={wide}:{tall}"
    return Image.open(io.BytesIO(ff("-ss", at, "-i", clip, "-frames:v", 1, "-vf", fit, "-f", "image2pipe", "-c:v", "png", "-"))).convert("RGBA")


def stand_out(inked, bare):
    """The middle of the letters against the hardest tenth of what lies behind them."""
    change = np.abs(inked - bare).sum(axis=2) if inked.size else np.zeros((1, 1))
    if change.max() < 0.03:
        return 1.0
    ink = change > change.max() * 0.7
    letters, behind = light(np.median(inked[ink], axis=0)), light(bare[ink])
    ratios = (np.maximum(letters, behind) + 0.05) / (np.minimum(letters, behind) + 0.05)
    return float(np.percentile(ratios, 10))


def light(rgb):
    linear = np.where(rgb <= 0.04045, rgb / 12.92, ((rgb + 0.055) / 1.055) ** 2.4)
    return linear @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def covers(a, b):
    across, down = min(a["r"], b["r"]) - max(a["x"], b["x"]), min(a["b"], b["b"]) - max(a["y"], b["y"])
    return across > 0 and down > 0 and across * down > 0.15 * min((w["r"] - w["x"]) * (w["b"] - w["y"]) for w in (a, b))


def faults(words, contrasts, shape, film):
    """What is wrong with the words in one picture, in plain sentences."""
    wide, tall = SHAPES[shape]
    left, top, right, bottom = SAFE_FILM[shape] if film else SAFE_STILL
    found = []
    for w, contrast in zip(words, contrasts):
        name = f'"{w["text"][:40]}"'
        if w["x"] < -1 or w["y"] < -1 or w["r"] > wide + 1 or w["b"] > tall + 1:
            found.append(f"{name} runs off the frame")
        elif w["cut"]:
            found.append(f"{name} is cut off by its box")
        elif w["x"] < left * wide - 1 or w["r"] > right * wide + 1 or w["y"] < top * tall - 1 or w["b"] > bottom * tall + 1:
            where = f"x {left * wide:.0f} to {right * wide:.0f}, y {top * tall:.0f} to {bottom * tall:.0f}"
            found.append(f"{name} leaves the safe area ({where}); it is at x {w['x']:.0f} to {w['r']:.0f}, y {w['y']:.0f} to {w['b']:.0f}")
        if w["size"] < SMALLEST * min(wide, tall) - 0.5:
            found.append(f"{name} is too small to read on a phone: {w['size']:.0f} px, at least {SMALLEST * min(wide, tall):.0f}")
        if not w["packed"]:
            found.append(f"{name} uses the font {w['font']}, which is not packed with the page, so other computers would draw it differently")
        if contrast is not None and contrast < PALEST:
            found.append(f"{name} is too pale against its background: contrast {contrast:.1f}, at least {PALEST:.0f}")
    for i, a in enumerate(words):
        for b in words[i + 1 :]:
            if any(covers(p, q) for p in a["lines"] for q in b["lines"]):
                found.append(f'"{a["text"][:30]}" and "{b["text"][:30]}" lie on top of each other')
    return found


def judge(found, what, draft):
    """A draft only says what is wrong, so that you can see it. A finished file is not made until it is right."""
    found = list(dict.fromkeys(found))
    why = f"{what} is not ready:\n  " + "\n  ".join(found[:12])
    require(draft or not found, why)
    if found:
        print(why, flush=True)


def stills(stage, count, folder, name, draft):
    """One picture, or one for each slide and a PDF of them all."""
    made, found = [], []
    for i in range(max(1, count)):
        if count:
            stage.slide(i)
        stage.go(0)
        words = stage.words()
        found += [f"slide {i + 1}: {f}" if count else f for f in faults(words, stage.contrast(words), stage.shape, False)]
        made.append(folder / (f"{name}_{stage.shape}_{i + 1:02}.png" if count else f"{name}_{stage.shape}.png"))
        made[-1].write_bytes(stage.shot())
    judge(found, f"{name} {stage.shape}", draft)
    if count:
        pages = [Image.open(p).convert("RGB") for p in made]
        made.append(folder / f"{name}_{stage.shape}.pdf")
        pages[0].save(made[-1], save_all=True, append_images=pages[1:], resolution=144, quality=95)
    return made


class Reading:
    """Keeps track of how long each line of a film can be read, and looks at the words only while they stand still."""

    def __init__(self, shape):
        self.shape, self.last, self.first, self.until, self.found, self.measured = shape, {}, {}, {}, [], set()

    def look(self, stage, at):
        words = stage.words()
        for w in words:  # a number that counts up is one line, not a new one each time
            w["line"] = re.sub(r"\d", "0", w["text"])
        still = [w for w in words if w["line"] in self.last and max(abs(w[k] - self.last[w["line"]][k]) for k in "xyb") < 3]
        # Contrast takes two extra pictures, so once for each line and then once a second.
        due = [w for w in still if at % 1 < LOOK_EVERY or w["line"] not in self.measured]
        self.measured |= {w["line"] for w in due}
        measured = dict(zip([w["text"] for w in due], stage.contrast(due)))
        self.found += [f"{at:.1f} s: {f}" for f in faults(still, [measured.get(w["text"]) for w in still], self.shape, True)]
        for w in words:
            self.first.setdefault(w["line"], at)
            self.until[w["line"]] = at
        self.last = {w["line"]: w for w in words}

    def verdict(self):
        texts = list(self.first)
        for text in texts:
            # A line that is typed out or counted up is judged by its last state.
            if any(other != text and other.startswith(text) for other in texts) or not any(c.isalpha() for c in text):
                continue
            there, needed = self.until[text] - self.first[text] + LOOK_EVERY, max(0.7, READ * len(text.split()))
            if there < needed:
                self.found.append(f'"{text[:40]}" can be read for only {there:.1f} s; it needs {needed:.1f}')
        seen, once = set(), []
        for f in self.found:  # one complaint for each fault, at the first moment it shows
            key = f.split(" s: ", 1)[-1].split("; it is at")[0].split(": contrast")[0]
            if key not in seen:
                seen.add(key)
                once.append(f)
        return once


def film(stage, about, folder, name, draft, over):
    seconds, target = about["seconds"], folder / f"{name}_{stage.shape}.mp4"
    frames, reading, began = round(seconds * FPS), Reading(stage.shape), time.time()
    zoom = 0.5 if draft else 1
    size = f"{round(stage.wide * zoom / 2) * 2}:{round(stage.tall * zoom / 2) * 2}"  # the encoder wants even numbers
    if over:
        long = float(probe(over)["format"]["duration"])
        require(long >= seconds, f"the clip lasts {long:.1f} s, the page {seconds:g} s")
        stage.eye.send("Emulation.setDefaultBackgroundColorOverride", {"color": {"r": 0, "g": 0, "b": 0, "a": 0}})
    with tempfile.TemporaryDirectory() as tmp:
        silent = Path(tmp) / "silent.mp4"
        pictures = ["-f", "image2pipe", "-framerate", FPS, "-c:v", "png", "-i", "-"]
        if over:
            inputs = ["-i", over, *pictures]
            graph = f"[0:v]fps={FPS},scale={size}:force_original_aspect_ratio=increase,crop={size},setsar=1[clip];[1:v]scale={size}[page];[clip][page]overlay=format=auto:shortest=1,format=yuv420p[v]"
        else:
            inputs, graph = pictures, f"[0:v]scale={size},format=yuv420p[v]"
        command = ["ffmpeg", "-nostdin", "-v", "error", "-y", *inputs, "-filter_complex", graph, "-map", "[v]", "-c:v", "libx264", "-preset", "medium", "-crf", 17,
                   "-color_primaries", "bt709", "-color_trc", "bt709", "-colorspace", "bt709", "-r", FPS, "-frames:v", frames, silent]
        maker = subprocess.Popen(list(map(str, command)), stdin=subprocess.PIPE, stderr=subprocess.PIPE)
        try:
            for i in range(frames):
                stage.go(i / FPS)
                maker.stdin.write(stage.shot())
                if i % round(LOOK_EVERY * FPS) == 0:
                    stage.behind = clip_frame(over, i / FPS, stage.wide, stage.tall) if over else None
                    reading.look(stage, i / FPS)
            maker.stdin.close()
        except BrokenPipeError:
            pass
        said = maker.stderr.read().decode()
        require(maker.wait() == 0, f"the film could not be written: {said[-400:]}")
        judge(reading.verdict(), f"{name} {stage.shape}", draft)
        mix(silent, about, over, target)
    seen = probe(target)
    picture = next(s for s in seen["streams"] if s["codec_type"] == "video")
    require(f"{picture['width']}:{picture['height']}" == size, f"{target.name} has the wrong frame size")
    require(abs(float(seen["format"]["duration"]) - seconds) < 0.15, f"{target.name} has the wrong length")
    print(f"{target.name}: {seconds:g} s of film in {time.time() - began:.0f} s", flush=True)
    return [target]


def mix(silent, about, over, target):
    """Puts the page's sounds, or the clip's own, under the film and brings them to the asked loudness."""
    from pixel import loudness

    tracks = [(a["file"], a["at"], a["volume"]) for a in about["audio"]]
    if over and any(s["codec_type"] == "audio" for s in probe(over)["streams"]):
        tracks.append((over, 0, 1))
    if not tracks:
        ff("-i", silent, "-c", "copy", "-movflags", "+faststart", target)
        return
    seconds, asked, sound = about["seconds"], about["loudness"], silent.with_name("sound.wav")
    inputs, graph = [], []
    for i, (path, at, volume) in enumerate(tracks):
        inputs += ["-i", path]
        graph.append(f"[{i}:a]aresample=48000,aformat=channel_layouts=stereo,volume={volume},adelay={round(at * 1000)}:all=1[t{i}]")
    names = "".join(f"[t{i}]" for i in range(len(tracks)))
    graph.append(f"{names}amix=inputs={len(tracks)}:normalize=0:duration=longest,apad,atrim=0:{seconds},afade=t=out:st={max(0, seconds - 0.5)}:d=0.5[a]")
    ff(*inputs, "-filter_complex", ";".join(graph), "-map", "[a]", "-c:a", "pcm_f32le", sound)
    for _ in range(4):  # the limiter takes a little back, so measure and correct again
        level, _peak = loudness(sound)
        require(level > -60, "the sound of this film is silent")
        if abs(level - asked) < 0.3:
            break
        louder = sound.with_suffix(".next.wav")
        ff("-i", sound, "-af", f"volume={asked - level:.2f}dB,alimiter=limit=0.8:level=false", "-c:a", "pcm_f32le", louder)
        louder.replace(sound)
    ff("-i", silent, "-i", sound, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", target)
    level, peak = loudness(target)
    require(abs(level - asked) <= 1 and peak <= -1, f"{target.name} came out at {level} LUFS, peak {peak} dB, instead of {asked}")


def make(path, folder, shapes, draft, over=None):
    from playwright.sync_api import Error, sync_playwright

    page = find(path)
    require(not over or over.is_file(), f"no clip at {over}")
    folder.mkdir(parents=True, exist_ok=True)
    require(not folder.is_relative_to(HOME), "choose a folder outside design/")
    server = serve(page.parent)
    address, name = f"http://127.0.0.1:{server.server_port}", page.parent.name if page.name == "index.html" else page.stem
    made = []
    try:
        with sync_playwright() as play:
            chrome = browser(play)
            todo = list(shapes)
            while True:
                shape = todo.pop(0) if todo else "4x5"
                stage = Stage(chrome, address, page.name, shape, draft)
                about = stage.about()
                if not shapes:  # the page says which shapes it is made for
                    require(set(about["shapes"]) <= set(SHAPES), f"data-shapes knows {' '.join(SHAPES)}")
                    shapes = about["shapes"] or ["4x5", "9x16", "16x9"]
                    todo = list(shapes)
                    if todo[0] == shape:
                        todo.pop(0)
                    else:
                        stage.close()
                        continue
                for a in about["audio"]:
                    a["file"] = HOME / a["src"].lstrip("/") if a["src"].startswith("/kit/") else page.parent / a["src"].lstrip("/")
                    require(a["file"].is_file(), f"missing sound: {a['src']}")
                require(over or not about["over"], "this page goes over a clip: add --over clip.mp4")
                if about["seconds"]:
                    made += film(stage, about, folder, name, draft, over)
                else:
                    require(not over, "only a film can go over a clip: give the page data-seconds")
                    made += stills(stage, about["slides"], folder, name, draft)
                stage.close()
                if not todo:
                    break
            chrome.close()
    except Error as e:
        raise ValueError("the page has a fault:\n  " + "\n  ".join(str(e).splitlines()[:3])) from e
    finally:
        server.shutdown()
    print("Design ready:\n" + "\n".join(f"  {p}" for p in made))
    return made


def show(path, port=8137):
    """Serves the page so that a person can watch it play in their own browser."""
    page = find(path)
    server = serve(page.parent, port)
    print(f"http://127.0.0.1:{server.server_port}/{page.name}   (Ctrl+C stops it)", flush=True)
    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        server.shutdown()


if __name__ == "__main__":
    print(json.dumps(sorted(p.name for p in (HOME / "starters").iterdir())))
