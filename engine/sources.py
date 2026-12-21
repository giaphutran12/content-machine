import hashlib
import json
import os
import subprocess
from pathlib import Path

import numpy as np
import pillow_heif
from PIL import Image, ImageOps

pillow_heif.register_heif_opener()


def require(ok, why):
    if not ok:
        raise ValueError(why)


def save(path, data):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False))
    tmp.replace(path)


def read(path):
    return json.loads(path.read_text())


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def ff(*args):
    return subprocess.check_output(
        ["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-y", *map(str, args)]
    )


def pcm(path, rate=16000, start=0, length=None):
    return np.frombuffer(
        ff(
            "-ss",
            start,
            "-i",
            path,
            *(["-t", length] if length else []),
            "-vn",
            "-ac",
            1,
            "-ar",
            rate,
            "-f",
            "f32le",
            "-",
        ),
        "<f4",
    )


def files(root):
    entries = sorted(p for p in root.rglob("*") if p.name != ".DS_Store")
    require(not any(p.is_symlink() for p in entries), "symlink in staged raw media")
    return [p for p in entries if p.is_file()]


def probe(p):
    return json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_streams",
                "-show_format",
                "-of",
                "json",
                p,
            ]
        )
    )


def inspect(p):
    from faster_whisper.vad import get_speech_timestamps

    if p.suffix.lower() in {
        ".jpg",
        ".jpeg",
        ".png",
        ".webp",
        ".heif",
        ".heic",
        ".tiff",
    }:
        with Image.open(p) as img:
            img.load()
            w, h = ImageOps.exif_transpose(img).size
        kind, d, a = "still", 0, False
    else:
        info = probe(p)
        streams = info["streams"]
        v = next(
            (
                s
                for s in streams
                if s["codec_type"] == "video" and not s["disposition"]["attached_pic"]
            ),
            None,
        )
        a = any(s["codec_type"] == "audio" for s in streams)
        require(v or a, f"No streams {p}")
        kind = "video" if v else "voice"
        d = float((v or {}).get("duration", info["format"]["duration"]))
        require(d > 0, f"Empty {p}")
        w = h = 0
        if v:
            w, h = v["width"], v["height"]
            angle = next(
                (x["rotation"] for x in v.get("side_data_list", []) if "rotation" in x),
                0,
            )
            if angle % 180:
                w, h = h, w
            ff(
                "-threads",
                3,
                "-i",
                p,
                "-an",
                "-fps_mode",
                "passthrough",
                "-f",
                "null",
                "-",
            )
    speech = False
    if a:
        samples = pcm(p)
        require(len(samples) > 0, f"No samples {p}")
        speech = bool(get_speech_timestamps(samples))
    return {
        "kind": kind,
        "duration": d,
        "width": w,
        "height": h,
        "audio": a,
        "speech": speech,
        "orientation": "audio"
        if not w
        else "portrait"
        if w < h
        else "landscape"
        if w > h
        else "square",
        "sha256": digest(p),
    }


def inventory(root, out, expected=None):
    rows, errors = {}, []
    require(expected is None or expected > 0, "expected file count must be positive")
    for p in files(root):
        name = str(p.relative_to(root))
        try:
            rows[name] = inspect(p)
        except (
            OSError,
            ValueError,
            KeyError,
            TypeError,
            RuntimeError,
            subprocess.SubprocessError,
        ) as e:
            errors.append(f"{name}: {e}")
    if expected is not None and expected != len(rows):
        errors.append(f"expected {expected} opened {len(rows)}")
    save(out / "inventory.json", {"root": str(root), "files": rows, "errors": errors})
    print(len(rows), "opened,", len(errors), "errors", flush=True)
    require(rows and not errors, "\n".join(errors) or "empty folder")


def load_inventory(out):
    doc = read(out / "inventory.json")
    root = Path(doc["root"])
    rows = doc["files"]
    require(rows and not doc["errors"], "incomplete inventory")
    require(
        {str(p.relative_to(root)): digest(p) for p in files(root)}
        == {n: r["sha256"] for n, r in rows.items()},
        "source set changed, repeat inventory",
    )
    return root, rows


def transcribe(root, out):
    from faster_whisper import WhisperModel

    actual, rows = load_inventory(out)
    require(actual == root, "wrong raw folder")
    models = {}
    folder = out / "words"
    folder.mkdir(exist_ok=True)
    for name, r in sorted(rows.items(), key=lambda item: item[1]["kind"] != "voice"):
        if not r["audio"]:
            continue
        key = "VO_MODEL" if r["kind"] == "voice" else "CAMERA_MODEL"
        model = os.getenv(key, "large-v3")
        dest = folder / (r["sha256"] + ".json")
        if dest.exists():
            cached = read(dest)
            prior = rows.get(cached.get("name"), {}).get("sha256")
            if (
                cached.get("model") == model
                and cached.get("source_sha256", prior) == r["sha256"]
                and isinstance(cached.get("words"), list)
            ):
                print(
                    r["sha256"][:10], "verified cache", len(cached["words"]), flush=True
                )
                continue
        if model not in models:
            models.clear()
            models[model] = WhisperModel(
                model,
                device="cpu",
                compute_type="int8",
                cpu_threads=4,
                local_files_only=True,
            )
        segments, _ = models[model].transcribe(
            pcm(root / name),
            word_timestamps=True,
            condition_on_previous_text=False,
            vad_filter=True,
            beam_size=2,
        )
        words = [
            [round(w.start, 3), round(w.end, 3), w.word.strip()]
            for s in segments
            for w in s.words
        ]
        save(
            dest,
            {
                "name": name,
                "source_sha256": r["sha256"],
                "model": model,
                "words": words,
            },
        )
        print(r["sha256"][:10], len(words), "words", flush=True)
