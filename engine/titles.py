"""Big words that sit behind the person: depth titles, steps and counters.

The planner only picks a phrase the creator says. Everything on screen is read
from that phrase, so a title can never claim something that was not spoken.
A title that cannot be placed cleanly is left out and reported, and the draft
still ships.
"""

import hashlib
import json
import math
import os
import re
import subprocess
from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

from pacing import elapsed
from sources import digest, np, probe, read, require, save

FPS = 30
VERSION = 1
STYLES = ("behind", "step", "number")
MAX_TITLES = 5
SHORTEST = 36  # 1.2 s: long enough to read
MATTE_SHA256 = "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9"
SMALL = 4  # placement is searched on a quarter-size copy
UNITS = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen "
    "fourteen fifteen sixteen seventeen eighteen nineteen"
).split()
TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split()
FIGURE = re.compile(r"([$€£]?)(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(%?)")


# What the title says


def plain(word):
    return word.strip(" .,!?;:\"'“”‘’()").casefold()


def spoken_number(words):
    """Return (value, words used) for a number written out at the start."""
    total = group = used = 0
    for word in words:
        parts = word.split("-")
        if all(p in UNITS or p in TENS for p in parts):
            for p in parts:
                group += UNITS.index(p) if p in UNITS else 20 + 10 * TENS.index(p)
        elif word == "hundred" and group:
            group *= 100
        elif word == "thousand" and group:
            total, group = total + group * 1000, 0
        else:
            break
        used += 1
    return total + group, used


def figure(said):
    """Split "200 kids" or "two hundred kids" into a counter and its unit."""
    words = said.split()
    match = FIGURE.fullmatch(words[0].strip(" .,!?;:"))
    if match:
        sign, whole, decimals, percent = match.groups()
        return {
            "value": float(whole.replace(",", "") + (decimals or "")),
            "decimals": len(decimals or ".") - 1,
            "commas": "," in whole,
            "prefix": sign,
            "suffix": percent,
        }, " ".join(plain(w) for w in words[1:])
    value, used = spoken_number([plain(w) for w in words])
    require(used, "a number title must start with the number: " + said)
    return {
        "value": value,
        "decimals": 0,
        "commas": value >= 1000,
        "prefix": "",
        "suffix": "",
    }, " ".join(plain(w) for w in words[used:])


def counted(fig, share=1):
    comma = "," if fig["commas"] else ""
    number = format(fig["value"] * share, f"{comma}.{fig['decimals']}f")
    return fig["prefix"] + number + fig["suffix"]


def wording(title):
    """Validate the planner's request and return the text to draw."""
    require(
        isinstance(title, dict) and set(title) <= {"style", "said", "n"},
        "a title has style, said and, for steps, n",
    )
    style, said = title.get("style"), title.get("said")
    require(style in STYLES, "unknown title style " + str(style))
    require(isinstance(said, str) and said.strip(), "a title needs the spoken words")
    require((style == "step") == ("n" in title), "only a step title has a number n")
    small = " ".join(plain(w) for w in said.split())
    if style == "number":
        fig, small = figure(said)
    require(len(small.split()) <= 4 and len(small) <= 26, "title too long " + said)
    if style == "behind":
        require(len(small.split()) <= 2 and len(small) <= 16, "title too long " + said)
        return {"style": style, "big": small, "small": ""}
    if style == "step":
        require(type(title["n"]) is int and 1 <= title["n"] <= 9, "step n is 1 to 9")
        return {"style": style, "big": str(title["n"]), "small": small}
    return {"style": style, "big": counted(fig), "small": small, "figure": fig}


# When it shows


def schedule(title, lines, spoken, shots):
    """Start on the first spoken word and stay inside one picture shot."""
    words = [plain(w) for w in title["said"].split()]
    text = wording(title)
    hit = None
    for line, take in zip(lines, spoken):
        said = [plain(w) for w in take["text"].split()]
        for i in range(len(said) - len(words) + 1):
            if said[i : i + len(words)] == words:
                hit = line, take["timing"], i
                break
        if hit:
            break
    require(hit, "title words are not spoken in this beat: " + title["said"])
    line, timing, i = hit

    def output_frame(t):
        return line["at"] + round(
            elapsed(t, line["start"], line["gap_cuts"], line["speed"]) * FPS
        )

    onset = output_frame(timing[i])
    after = i + len(words)
    done = output_frame(timing[after] if after < len(timing) else line["silence"])
    shot = next(s for s in shots if s["at"] <= onset < s["at"] + s["frames"])
    stop = min(shot["at"] + shot["frames"], max(onset + 45, done + 27))
    if stop - onset < SHORTEST:
        return None, "the shot ends before the title can be read"
    text.update({"from": onset - shot["at"], "frames": stop - onset})
    return shot, text


def check_sequence(titles):
    require(len(titles) <= MAX_TITLES, f"at most {MAX_TITLES} titles in one video")
    steps = [t["n"] for t in titles if t["style"] == "step"]
    require(steps == list(range(1, len(steps) + 1)), "steps must count 1, 2, 3")


# Where the person is


def model_path():
    default = Path.home() / ".cache/content-machine/modnet.onnx"
    return Path(os.getenv("MATTE_MODEL", default))


@lru_cache(1)
def matte_session(path):
    import onnxruntime

    require(digest(Path(path)) == MATTE_SHA256, "wrong matte model, download it again")
    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = 4
    options.log_severity_level = 3
    return onnxruntime.InferenceSession(
        path, options, providers=["CPUExecutionProvider"]
    )


def person_matte(frame):
    """One value per pixel at model size, 255 on a person."""
    h, w = frame.shape[:2]
    scale = 512 / min(h, w)
    size = [max(32, round(d * scale / 32) * 32) for d in (w, h)]
    x = np.asarray(Image.fromarray(frame).resize(size, Image.BILINEAR), np.float32)
    x = (x / 127.5 - 1).transpose(2, 0, 1)[None]
    session = matte_session(str(model_path()))
    y = session.run(None, {session.get_inputs()[0].name: x})[0][0, 0]
    return (y.clip(0, 1) * 255).astype("uint8")


def resized(mask, w, h):
    return (
        np.asarray(Image.fromarray(mask).resize((w, h), Image.BILINEAR), np.float32)
        / 255
    )


def unstable(mattes):
    """A person moves a little between frames. A broken cut-out jumps."""
    for a, b in zip(mattes, mattes[1:]):
        a, b = a > 127, b > 127
        joined = (a | b).sum()
        if joined > 0.02 * a.size and (a & b).sum() < 0.6 * joined:
            return True
    return False


def doubtful(mattes):
    """Real people come out almost fully solid. A guess is mostly half-tones."""
    sure = [(m > 230).sum() / max(1, (m > 25).sum()) for m in mattes]
    return float(np.median(sure)) < 0.8


def person_large_enough(mattes):
    return float(np.median([(m > 127).mean() for m in mattes])) >= 0.03


# Where the words go


def title_font(size):
    path = os.getenv("VLOG_FONT", "/System/Library/Fonts/HelveticaNeue.ttc")
    return ImageFont.truetype(
        path, max(8, round(size)), index=int(os.getenv("VLOG_FACE", "10"))
    )


def fitted(text, width, tallest):
    size = tallest
    length = title_font(size).getlength(text)
    return min(size, size * width / length)


def layout(title, w, h, shrink=1):
    """Rows of (text, font size, x, baseline) in a block whose top is zero."""
    unit = w / 1080
    tall = h / w > 1.5
    left, right = (120 * unit, 888 * unit) if tall else (60 * unit, 1020 * unit)
    width = (right - left) * 0.96 * shrink
    if title["style"] == "behind":
        words = title["big"].split()
        rows = words if len(title["big"]) > 9 else [title["big"]]
        size = min(fitted(row, width, 360 * unit * shrink) for row in rows)
        rows = [(row, size) for row in rows]
    elif title["style"] == "number":
        rows = [(title["big"], fitted(title["big"], width * 0.8, 260 * unit * shrink))]
        if title["small"]:
            rows.append((title["small"], fitted(title["small"], width * 0.8, 72 * unit * max(shrink, 0.7))))
    else:
        label = title["big"] + "  " + title["small"]
        rows = [(label, fitted(label, width, 92 * unit * shrink))]
    placed, y = [], 0
    for text, size in rows:
        y += size * 0.95
        placed.append((text, size, y))
    return placed, (left, right)


def draw(rows, x, top, w, h, align):
    ink = Image.new("L", (w, h))
    pen = ImageDraw.Draw(ink)
    for text, size, base in rows:
        pen.text((x, top + base), text, font=title_font(size), fill=255, anchor=align)
    return ink


def letters(rows, x, top, align):
    """Horizontal span and band of every letter, to check each one is readable."""
    for text, size, base in rows:
        font = title_font(size)
        start = x - (font.getlength(text) / 2 if align == "ms" else 0)
        for i, char in enumerate(text):
            if char.strip():
                yield (
                    start + font.getlength(text[:i]),
                    start + font.getlength(text[: i + 1]),
                    top + base - size,
                    top + base + size * 0.25,
                )


def hidden(ink, boxes, people):
    """Share of the title behind the person: per frame, and for its worst letter.

    A head may cross a letter for a moment. The eye fills that in, so a letter is
    judged by the share hidden in all but its worst fifth of the frames.
    """
    whole = (people * ink).sum(axis=(1, 2)) / max(1, ink.sum())
    worst = 0
    for a, b, c, d in boxes:
        part = np.s_[
            max(0, int(c / SMALL)) : math.ceil(d / SMALL),
            max(0, int(a / SMALL)) : math.ceil(b / SMALL),
        ]
        letter = ink[part]
        if letter.sum() > 0:
            share = (people[(slice(None), *part)] * letter).sum(axis=(1, 2))
            worst = max(worst, float(np.percentile(share, 80) / letter.sum()))
    return whole, worst


def place(title, mattes, w, h, caption_y):
    """Find the spot where the words read best. Return it, or the reason not to."""
    unit = w / 1080
    small_w, small_h = w // SMALL, h // SMALL
    people = np.stack([resized(m, small_w, small_h) for m in mattes[::3]])
    behind = title["style"] == "behind"
    # The subtitle can take two rows above its baseline.
    floor = caption_y * h - 130 * unit
    ceiling = (0.15 if h / w > 1.5 else 0.10) * h
    best = None
    for shrink in (1, 0.85, 0.7, 0.55):
        rows, (left, right) = layout(title, w, h, shrink)
        align = "ms" if behind else "ls"
        for x in [(left + right) / 2] if behind else [left, left + 0.35 * (right - left)]:
            reach = max(title_font(s).getlength(t) for t, s, _ in rows)
            if not behind and x + reach > right:
                continue
            # Capitals start a fifth of the size below the row's own top.
            first = ceiling - 0.2 * rows[0][1]
            for top in np.arange(first, floor - rows[-1][2] - 24 * unit, 14 * unit):
                ink = np.asarray(
                    draw(rows, x, top, w, h, align).resize((small_w, small_h)),
                    np.float32,
                )
                whole, worst = hidden(ink, letters(rows, x, top, align), people)
                middle = float(np.median(whole))
                if behind:
                    fits = worst <= 0.5 and 0.04 <= middle and np.percentile(whole, 80) <= 0.45
                    score = abs(middle - 0.12) + 0.5 * (1 - shrink)
                else:
                    fits = worst <= 0.12
                    score = middle + 0.5 * (1 - shrink) + 0.02 * (x > left)
                if fits and (best is None or score < best[0]):
                    best = (score, rows, float(x), float(top), align, middle)
    if best is None:
        return None, (
            "the person hides too much of the words, or none of them"
            if behind
            else "no clear space beside the person"
        )
    return best[1:], None


def background_dim(frame, ink, person):
    """Darken the background only as much as white words need: 3:1 contrast."""
    seen = ink * (1 - person)
    if seen.sum() == 0:
        return None
    pixels = (frame / 255.0) @ np.array([0.2126, 0.7152, 0.0722])
    for dim in (0.2, 0.3, 0.4, 0.5):
        light = ((pixels * (1 - dim)) ** 2.2 * seen).sum() / seen.sum()
        if 1.05 / (light + 0.05) >= 3:
            return dim
    return None


# Putting it together


def smooth(x):
    x = min(1, max(0, x))
    return x * x * (3 - 2 * x)


def ink_at(title, spot, i, w, h):
    """The title's ink on its frame i. Text is only redrawn while it changes."""
    rows, x, top, align, _ = spot
    if title["style"] == "number" and title["figure"]["value"] >= 10 and i < 24:
        share = 1 - (1 - i / 24) ** 3
        rows = [(counted(title["figure"], share), *rows[0][1:]), *rows[1:]]
    if title["style"] != "step" or i >= 26:
        return draw(rows, x, top, w, h, align)
    # A step opens as one huge numeral, then settles into its label.
    text, size, base = rows[0]
    travel = smooth((i - 14) / 12)
    large = min(420 * w / 1080, 0.3 * h)
    now = large + (size - large) * travel
    ink = draw([(title["big"], now, now * 0.95 + (base - size * 0.95) * travel)], x, top, w, h, align)
    if travel > 0.6:
        label = draw(rows, x, top, w, h, align).point(
            lambda v: round(v * (travel - 0.6) / 0.4)
        )
        skip = round(x + title_font(size).getlength(title["big"] + " "))
        ink.paste(label.crop((skip, 0, w, h)), (skip, 0))
    return ink


def composite(frame, matte, ink, dim, strength, w, h):
    person = resized(matte, w, h)[..., None]
    picture = frame.astype(np.float32)
    back = picture * (1 - dim * strength)
    left, top, right, bottom = ink.getbbox() or (0, 0, 1, 1)
    pad = round(30 * w / 1080)
    box = (max(0, left - pad), max(0, top - pad), min(w, right + pad), min(h, bottom + pad))
    patch = ink.crop(box)
    shadow = patch.filter(ImageFilter.GaussianBlur(9 * w / 1080))
    words = np.asarray(patch, np.float32)[..., None] / 255 * strength
    shade = np.asarray(shadow, np.float32)[..., None] / 255 * 0.45 * strength
    area = np.s_[box[1] : box[3], box[0] : box[2]]
    back[area] = back[area] * (1 - shade) * (1 - words) + 255 * words
    return (back * (1 - person) + picture * person).round().astype("uint8")


def frames_of(path, w, h):
    # Name the matrix both ways, so untouched frames keep their exact colour.
    process = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-nostdin", "-i", str(path), "-vf",
         "scale=in_color_matrix=bt709:in_range=tv,format=rgb24",
         "-f", "rawvideo", "-"],
        stdout=subprocess.PIPE,
    )
    size = w * h * 3
    while len(raw := process.stdout.read(size)) == size:
        yield np.frombuffer(raw, "u1").reshape(h, w, 3)
    process.stdout.close()
    require(process.wait() == 0, "cannot read " + path.name)


def write_titled(clip, dest, title, mattes, spot, dim, w, h):
    encoder = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-nostdin", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
         "-s", f"{w}x{h}", "-r", str(FPS), "-i", "-", "-vf",
         "scale=out_color_matrix=bt709:out_range=tv,setsar=1,format=yuv420p",
         "-c:v", "libx264", "-threads", "4", "-preset", "veryfast", "-crf", "14",
         "-g", "60", "-video_track_timescale", "90000", str(dest)],
        stdin=subprocess.PIPE,
    )
    count = len(mattes)
    settled = None
    for n, frame in enumerate(frames_of(clip, w, h)):
        i = n - title["from"]
        if 0 <= i < count:
            if settled is None or i <= 26:
                settled = ink_at(title, spot, i, w, h)
            strength = smooth((i + 1) / 8) * smooth((count - i) / 8)
            frame = composite(frame, mattes[i], settled, dim, strength, w, h)
        encoder.stdin.write(frame.tobytes())
    encoder.stdin.close()
    require(encoder.wait() == 0, "cannot write " + dest.name)


def add_title(clip, dest, title, caption_y, w, h):
    """Write the titled shot. Return None, or why the title was left out."""
    if not model_path().is_file():
        return "the matte model is not installed, run scripts/get-matte-model.sh"
    length = int(probe(clip)["streams"][0]["nb_frames"])
    count = min(title["frames"], length - title["from"])
    if count < SHORTEST:
        return "the shot ends before the title can be read"
    mattes, middle = [], None
    for n, frame in enumerate(frames_of(clip, w, h)):
        if title["from"] <= n < title["from"] + count:
            mattes.append(person_matte(frame))
            if len(mattes) == count // 2:
                middle = frame.copy()
    if person_large_enough(mattes):
        if unstable(mattes) or doubtful(mattes):
            return "the cut-out around the person is not clean"
    elif title["style"] == "behind":
        return "no person large enough to stand in front of the words"
    else:
        # Nobody is there. Ignore stray specks instead of drawing around them.
        mattes = [np.zeros_like(m) for m in mattes]
    spot, reason = place(title, mattes, w, h, caption_y)
    if reason:
        return reason
    ink = np.asarray(draw(*spot[:3], w, h, spot[3]), np.float32) / 255
    dim = background_dim(middle, ink, resized(mattes[count // 2 - 1], w, h))
    if dim is None:
        return "the background is too bright for white words"
    write_titled(clip, dest, title, mattes, spot, dim, w, h)
    require(
        int(probe(dest)["streams"][0]["nb_frames"]) == length, "short titled shot"
    )
    return None


def titled_shot(clip, dest, title, caption_y, w, h, cache):
    """Reuse a finished title when the shot, words, font and size are the same."""
    font = os.getenv("VLOG_FONT", "/System/Library/Fonts/HelveticaNeue.ttc")
    key = [VERSION, MATTE_SHA256, digest(clip), title, caption_y, w, h,
           digest(Path(font)), os.getenv("VLOG_FACE", "10"), model_path().is_file()]
    name = "title-" + hashlib.sha256(json.dumps(key).encode()).hexdigest()
    stored, receipt = cache / (name + ".mp4"), cache / (name + ".json")
    if receipt.is_file():
        known = read(receipt)
        if known["reason"]:
            return known["reason"]
        if stored.is_file() and digest(stored) == known["sha256"]:
            dest.write_bytes(stored.read_bytes())
            return None
    reason = add_title(clip, dest, title, caption_y, w, h)
    if reason is None:
        stored.write_bytes(dest.read_bytes())
    save(receipt, {"reason": reason, "sha256": None if reason else digest(dest)})
    return reason
