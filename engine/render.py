import hashlib
import itertools
import json
import math
import os
import shutil
import subprocess

from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

from pacing import compress_audio, elapsed
from sources import Path, digest, ff, np, pcm, probe, read, require, save
from story import FPS, timeline
from titles import VERSION as TITLES_VERSION, model_path, titled_shot

RATE = 48000
STEP = RATE // FPS


def measure(path):
    log = subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-hide_banner",
            "-i",
            str(path),
            "-vn",
            "-af",
            "loudnorm=I=-14:TP=-1.5:LRA=9:print_format=json",
            "-f",
            "null",
            "-",
        ],
        stderr=subprocess.PIPE,
        check=True,
        text=True,
    ).stderr
    stats = json.JSONDecoder().raw_decode(log[log.rindex("{") :])[0]
    return float(stats["input_i"]), float(stats["input_tp"])


def fade(x, n):
    n = min(n, len(x) // 2)
    if n:
        ramp = np.linspace(0, 1, n).reshape((n,) + (1,) * (x.ndim - 1))
        x[:n] *= ramp
        x[-n:] *= ramp[::-1]


def stereo(path, start, length):
    raw = ff(
        "-ss",
        start,
        "-i",
        path,
        "-t",
        length,
        "-vn",
        "-ac",
        2,
        "-ar",
        RATE,
        "-f",
        "f32le",
        "-",
    )
    return np.frombuffer(raw, "<f4").reshape(-1, 2).copy()


def rms(x):
    return max(0.0001, float(np.sqrt(np.mean(x * x))))


def music_envelope(voice_duck, shots, n):
    """Quiet under narration; drop out for synchronous live reactions."""
    env = 0.12 + 0.18 * voice_duck.copy()
    for shot in shots:
        if not shot.get("live"):
            continue
        i = shot["at"] * STEP
        j = min(n, i + shot["frames"] * STEP)
        if i >= n:
            continue
        env[i:j] = 0
        a, b = max(0, i - RATE // 4), min(n, j + RATE // 4)
        if i > a:
            env[a:i] *= np.linspace(1, 0, i - a)
        if b > j:
            env[j:b] *= np.linspace(0, 1, b - j)
    fade(env, RATE // 3)
    return env


def mix(root, folder, lines, shots, frames, room_tone=None, instrumental=None):
    """One timebase for narration, stereo camera sound and the final picture."""
    n = frames * STEP
    voice = np.zeros(n, np.float32)
    bed = np.zeros((n, 2), np.float32)
    duck = np.ones(n, np.float32)
    for s in shots:
        i = s["at"] * STEP
        if i >= n or s["sound"] == "mute":
            continue
        length = min(s["frames"] * STEP, n - i)
        x = stereo(root / s["file"], s["in"], length / RATE)[:length]
        require(len(x) >= max(1, length - STEP), "short native audio " + s["file"])
        target = (
            0.116 if s.get("live") else (0.091 if s["sound"] == "reaction" else 0.051)
        )
        x *= min(8, target / rms(x))
        fade(x, 2450)
        bed[i : i + len(x)] = x
    last_word = 0
    for line in lines:
        i = line["at"] * STEP
        if i >= n:
            continue
        start = line["start"]
        # Keep the measured 300 ms tail, replacing only audio that could leak
        # another take with quiet, independently selected location sound.
        length = round((line["end"] - start) * RATE)
        stop = min(length, round((line["safe_until"] - start) * RATE))
        end = round((line["silence"] - start) * RATE)
        x = pcm(root / line["file"], RATE, start, stop / RATE)[:stop].copy()
        require(len(x) >= end + round(0.055 * RATE), "short narration")
        x *= 0.114 / rms(x[:end])
        ramp = min(round(0.012 * RATE), len(x) // 2)
        x[:ramp] *= np.linspace(0, 1, ramp)
        x[end:] *= np.interp(
            np.arange(len(x) - end), [0, min(len(x) - end - 1, 0.095 * RATE)], [1, 0]
        )
        rate, cuts = line["speed"], line["gap_cuts"]
        # Apply the very same source-to-output map used by captions and shots.
        x = compress_audio(x, start, cuts, rate, RATE)
        length = round(elapsed(line["end"], start, cuts, rate) * RATE)
        end = round(elapsed(line["silence"], start, cuts, rate) * RATE)
        take = min(n - i, length, len(x))
        require(len(x) >= end + round(0.035 * RATE), "short paced narration")
        voice[i : i + take] = x[:take]
        last_word = i + end
        a, b = max(0, i - 14400), min(n, i + end + 14400)
        env = np.interp(
            np.arange(a, b),
            [i - 14400, i, i + end, i + end + 14400],
            [1, 0.25, 0.25, 1],
        )
        duck[a:b] = np.minimum(duck[a:b], env)
    if room_tone:
        # Never assume the first camera clip is clean room tone.
        x = stereo(root / room_tone["file"], room_tone["in"], room_tone["duration"])
        require(len(x) > RATE * 0.9 and rms(x) > 0.0001, "no usable room tone")
        x *= min(12, 0.007 / rms(x))
        overlap = int(0.18 * RATE)
        fade(x, overlap)
        for offset in range(0, n, len(x) - overlap):
            block = x[: n - offset]
            bed[offset : offset + len(block)] += block
    # Preserve the last word even in short exports. Ambience may fade under speech.
    fade_length = min(n, round(2.25 * RATE))
    bed[-fade_length:] *= np.linspace(1, 0, fade_length)[:, None]
    combined = bed * duck[:, None] + voice[:, None]
    if instrumental:
        path = folder.parent / instrumental["path"]
        require(path.is_file() and not path.is_symlink() and digest(path) == instrumental["sha256"], "instrumental changed")
        length = float(probe(path)["format"]["duration"])
        require(length >= 2, "instrumental must be at least two seconds")
        x = stereo(path, 0, min(length, n / RATE))
        require(len(x) >= min(n, RATE) and rms(x) > 0.001, "instrumental is empty")
        x *= min(3, 0.045 / rms(x))
        # Overlap-add short fades for a smooth repeat; avoid a discontinuity at loop joints.
        music = np.zeros_like(combined)
        overlap = min(RATE // 4, len(x) // 4)
        fade(x, overlap)
        for offset in range(0, n, len(x) - overlap):
            block = x[:n - offset]
            music[offset:offset + len(block)] += block
        combined += music * music_envelope(duck, shots, n)[:, None]
    tail = min(max(0, n - last_word), round(0.24 * RATE))
    if tail:
        combined[-tail:] *= np.linspace(1, 0, tail)[:, None]
    raw = folder / "mix.f32"
    combined.tofile(raw)
    wav = folder / "mix.wav"
    m4a = folder / "mix.m4a"
    gain, ceiling = 0, 0.76
    for _ in range(8):
        ff(
            "-f",
            "f32le",
            "-ar",
            RATE,
            "-ac",
            2,
            "-i",
            raw,
            "-af",
            f"highpass=f=78,acompressor=threshold=0.15:ratio=1.6:attack=12:release=135,"
            f"volume={gain}dB,aresample=192000,alimiter=limit={ceiling}:release=40:"
            "level=false:latency=1,aresample=48000",
            "-ac",
            2,
            "-c:a",
            "pcm_s24le",
            wav,
        )
        ff("-i", wav, "-c:a", "aac", "-b:a", "256k", m4a)
        loud, peak = measure(m4a)
        print("AAC LUFS, dBTP", loud, peak, flush=True)
        if abs(loud + 14) <= 0.08 and peak <= -1:
            raw.unlink()
            return m4a
        gain += -14 - loud
        if peak > -1:
            ceiling *= 0.88
    raise ValueError("mix failed loudness gate")


def placements(cues, shots, frames):
    """Keep one baseline for a phrase unless the next cut changes the safe area."""
    for a, b, text in cues:
        first, last = round(a * FPS), min(frames, round(b * FPS))
        if first >= frames:
            break
        for shot in shots:
            start = max(shot["at"], first)
            stop = min(shot["at"] + shot["frames"], last)
            if start < stop:
                yield start, stop, text, shot.get("caption_y", 0.6)


def overlay(folder, cues, w, h, frames, shots):
    path = os.getenv("VLOG_FONT", "/System/Library/Fonts/HelveticaNeue.ttc")
    scale = w / 1080
    tall = h / w > 1.5
    limit = (660 if tall else 930) * scale
    center = (450 if tall else 540) * scale
    font = ImageFont.truetype(
        path, round(46 * scale), index=int(os.getenv("VLOG_FACE", "10"))
    )
    expected_font = (
        os.getenv("VLOG_FONT_FAMILY", "Helvetica Neue"),
        os.getenv("VLOG_FONT_STYLE", "Medium"),
    )
    require(font.getname() == expected_font, "wrong font face; check VLOG_FONT settings")
    rows = []

    def add(file, length):
        if length > 0:
            rows.extend(
                [
                    f"file '{file}'",
                    "option framerate 30",
                    f"duration {length / FPS:.9f}",
                ]
            )

    Image.new("RGBA", (w, h)).save(folder / "blank.png")
    pos = 0
    for j, (start, stop, text, baseline) in enumerate(placements(cues, shots, frames)):
        y = round(baseline * h)
        center = (490 if tall and baseline < 0.42 else 450 if tall else 540) * scale
        require(pos <= start, "captions cannot overlap")
        require(start < stop and 1 <= len(text.split()) <= 7, "bad cue " + text)
        add("blank.png", start - pos)
        words = text.split()
        lines = [text]
        if font.getlength(text) > limit:
            require(len(words) >= 2, "caption too wide")
            k = min(
                range(1, len(words)),
                key=lambda k: max(
                    font.getlength(" ".join(g)) for g in [words[:k], words[k:]]
                ),
            )
            lines = [" ".join(words[:k]), " ".join(words[k:])]
        mask = Image.new("L", (w, h))
        draw = ImageDraw.Draw(mask)
        for i, line in enumerate(reversed(lines)):
            require(font.getlength(line) <= limit, "caption too wide " + line)
            draw.text(
                (center, y - i * round(54 * scale)),
                line,
                font=font,
                fill=255,
                anchor="ms",
            )
        box = mask.getbbox()
        require(
            box
            and box[1] >= (0.15 if tall else 0.10) * h
            and box[3] <= 0.64 * h
            and box[0] >= (120 if tall else 60) * scale
            and box[2]
            <= (888 if tall and box[3] < 840 * scale else 780 if tall else 1020)
            * scale,
            "unsafe caption ink",
        )
        # Blur only the glyph area, never the full frame.
        pad = round(24 * scale)
        left, top = max(0, box[0] - pad), max(0, box[1] - pad)
        crop = mask.crop((left, top, min(w, box[2] + pad), min(h, box[3] + pad)))
        shadow = crop.filter(ImageFilter.MaxFilter(2 * max(1, round(4 * scale)) + 1))
        shadow = shadow.filter(ImageFilter.GaussianBlur(6 * scale)).point(
            lambda x: int(0.74 * x)
        )
        im = Image.new("RGBA", (w, h))
        im.paste(
            (0, 0, 0, 255),
            (
                left,
                top + round(3 * scale),
                left + shadow.width,
                top + round(3 * scale) + shadow.height,
            ),
            shadow,
        )
        im.paste("#fcbe07", (0, 0, w, h), mask)
        file = f"c{j}.png"
        im.save(folder / file)
        add(file, stop - start)
        pos = stop
    add("blank.png", frames - pos)
    (folder / "subs.txt").write_text(
        "\n".join(rows + ["file 'blank.png'", "option framerate 30"]) + "\n"
    )


def track_position(shot):
    """Piecewise linear tracking, with time measured as a fraction of this shot."""
    start = shot["x"]
    if not shot.get("pan"):
        if "x_end" not in shot:
            return str(start)
        return f"{start}+({shot['x_end'] - start})*n/{max(1, shot['frames'] - 1)}"
    n = max(1, shot["frames"] - 1)
    points = [(0, start), *shot.get("pan", []), (1, shot.get("x_end", start))]
    result = None
    for (a, x), (b, y) in reversed(list(itertools.pairwise(points))):
        current = f"{x}+({y - x})*(n-{n * a})/{n * (b - a)}"
        result = current if result is None else f"if(lt(n,{n * b}),{current},{result})"
    return result


def crop_filter(shot, w, h):
    # Interpolate in source coordinates. Both deliverables read the original.
    zoom = shot.get("zoom", 1)
    target_w, target_h = (2 * round(d * zoom / 2) for d in (w, h))
    center = track_position(shot)
    return (
        f"fps=30,scale={target_w}:{target_h}:force_original_aspect_ratio=increase:force_divisible_by=2,"
        f"crop={w}:{h}:'max(0,min(iw-ow,iw*({center})-ow/2))':(ih-oh)*{shot.get('y', 0.5)},"
        "setsar=1,format=yuv420p"
    )


def asset_key(s, w, h, length, source_hash):
    data = [1, source_hash, s["in"], length, crop_filter(s, w, h), s["kind"]]
    return hashlib.sha256(json.dumps(data).encode()).hexdigest()


def encode(root, folder, shots, cues, frames, w, h, audio, dest):
    folder.mkdir(exist_ok=True)
    overlay(folder, cues, w, h, frames, shots)
    parts = []
    job = folder.parent.parent
    manifest = read(job / "inventory.json")["files"]
    cache = job / "shot-cache"
    cache.mkdir(exist_ok=True)
    reused = 0
    left_out = {}

    def use(j, s, clip):
        """Queue the shot, with its title when one fits. The clean trim stays for Premiere."""
        if s.get("title"):
            titled = folder / f"titled{j:03}.mp4"
            reason = titled_shot(
                clip, titled, s["title"], s.get("caption_y", 0.6), w, h, cache
            )
            if reason is None:
                clip = titled
            else:
                left_out[str(j)] = reason
                print(f"Title left out of shot {j}: {reason}", flush=True)
        parts.append(f"file '{clip.name}'")

    for j, s in enumerate(shots):
        length = min(s["frames"], frames - s["at"])
        if length <= 0:
            break
        path = root / s["file"]
        clip = folder / f"shot{j:03}.mp4"
        key = asset_key(s, w, h, length, manifest[s["file"]]["sha256"])
        cached = cache / (key + ".mp4")
        receipt = cache / (key + ".json")
        if (
            cached.is_file()
            and receipt.is_file()
            and digest(cached) == read(receipt)["sha256"]
        ):
            shutil.copyfile(cached, clip)
            use(j, s, clip)
            reused += 1
            continue
        if s["kind"] == "still":
            with Image.open(path) as photo:
                ImageOps.exif_transpose(photo).convert("RGB").save(folder / "still.png")
            args = ["-loop", "1", "-framerate", 30, "-i", folder / "still.png"]
        else:
            args = ["-ss", s["in"], "-i", path]
        filt = crop_filter(s, w, h)
        ff(
            *args,
            "-an",
            "-vf",
            filt,
            "-frames:v",
            length,
            "-c:v",
            "libx264",
            "-threads",
            4,
            "-preset",
            "veryfast",
            "-crf",
            16,
            "-g",
            60,
            "-video_track_timescale",
            90000,
            clip,
        )
        require(
            int(probe(clip)["streams"][0]["nb_frames"]) == length,
            "short shot " + s["file"],
        )
        shutil.copyfile(clip, cached)
        save(receipt, {"sha256": digest(clip)})
        use(j, s, clip)
    save(folder / "titles.json", left_out)
    print(f"Reused {reused} of {len(parts)} verified shots at {w} x {h}", flush=True)
    (folder / "shots.txt").write_text("\n".join(parts) + "\n")
    ff(
        "-f",
        "concat",
        "-safe",
        0,
        "-i",
        folder / "shots.txt",
        "-f",
        "concat",
        "-safe",
        0,
        "-i",
        folder / "subs.txt",
        "-i",
        audio,
        "-filter_complex",
        f"[0:v][1:v]overlay=0:0,fade=out:start_frame={max(0, frames - 15)}:nb_frames=14[v]",
        "-t",
        frames / FPS,
        "-fps_mode:v",
        "cfr",
        "-map",
        "[v]",
        "-map",
        "2:a",
        "-c:a",
        "copy",
        "-c:v",
        "libx264",
        "-threads",
        4,
        "-preset",
        "veryfast",
        "-crf",
        17,
        "-maxrate",
        "12M",
        "-bufsize",
        "18M",
        "-pix_fmt",
        "yuv420p",
        "-g",
        60,
        "-sc_threshold",
        0,
        "-color_primaries",
        "bt709",
        "-color_trc",
        "bt709",
        "-colorspace",
        "bt709",
        "-movflags",
        "+faststart",
        dest,
    )
    require(int(probe(dest)["streams"][0]["nb_frames"]) == frames, "frame drift")
    print(dest.name, frames, flush=True)


def output_folder(out):
    # A font or encoding change invalidates the preview as well as the export.
    font = Path(os.getenv("VLOG_FONT", "/System/Library/Fonts/HelveticaNeue.ttc"))
    version = [
        2, digest(out / "plan.json"), digest(font), os.getenv("VLOG_FACE", "10"),
        os.getenv("VLOG_FONT_FAMILY", "Helvetica Neue"),
        os.getenv("VLOG_FONT_STYLE", "Medium"),
    ]
    if any(s.get("title") for b in read(out / "plan.json")["beats"] for s in b["shots"]):
        # Installing the matte model later must rebuild a draft that skipped titles.
        version.append([TITLES_VERSION, model_path().is_file()])
    return out / hashlib.sha256(json.dumps(version).encode()).hexdigest()[:12]


def run(out, plan, cmd):
    root = Path(read(out / "inventory.json")["root"])
    shots, lines, cues = timeline(plan)
    folder = output_folder(out)
    folder.mkdir(exist_ok=True)
    preview = folder / "PREVIEW-9x16.mp4"
    receipt = folder / "finished.json"
    if receipt.exists():
        records = read(receipt)
        for file, sha in records.items():
            require(digest(folder / file) == sha, "delivered file changed: " + file)
        print("Verified existing draft", folder)
        return
    if cmd == "preview":
        if (
            preview.is_file()
            and (folder / "preview.json").exists()
            and digest(preview) == read(folder / "preview.json")["hash"]
        ):
            print("Verified existing preview", preview, flush=True)
            return
        frames = min(600, plan["frames"])
        audio = mix(root, folder, lines, shots, frames, plan.get("room_tone"), plan.get("instrumental"))
        encode(root, folder / "preview", shots, cues, frames, 540, 960, audio, preview)
        from sheet import sheet

        sheet(preview, list(range(math.ceil(frames / FPS))), 180, 5)
        from delivery import scan
        from package_check import check_video

        stats = check_video(preview, frames, (540, 960), True)
        hits = scan(preview, shots, frames / FPS)
        save(
            folder / "preview.json",
            {"hash": digest(preview), "audio": stats, "detector_events": len(hits)},
        )
        print("Preview for review", preview, flush=True)
        return
    require(
        preview.exists() and digest(preview) == read(folder / "preview.json")["hash"],
        "run preview first",
    )
    audio = mix(root, folder, lines, shots, plan["frames"], plan.get("room_tone"), plan.get("instrumental"))
    for size, h in [("4x5", 1350), ("9x16", 1920)]:
        dest = folder / f"draft_{size}.mp4"
        encode(root, folder / size, shots, cues, plan["frames"], 1080, h, audio, dest)
    from delivery import deliver

    deliver(folder, plan, shots, cues)
    seal(folder)


def seal(folder):
    files = [
        folder / n
        for n in [
            "draft_4x5.mp4",
            "draft_9x16.mp4",
            "timeline.xml",
            "subtitles.srt",
            "EDIT.md",
            "PREVIEW-9x16.mp4",
            "draft_4x5.jpg",
            "draft_9x16.jpg",
        ]
    ]
    files += sorted((folder / "media").iterdir())
    save(
        folder / "finished.json", {str(p.relative_to(folder)): digest(p) for p in files}
    )
