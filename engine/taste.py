"""Learn a creator's taste from videos they already finished. Codex watches; code checks every rule it writes."""

import json
import os
import re
import shutil
import subprocess
import tempfile
from datetime import date
from pathlib import Path

from planner import check_login
from sources import digest, ff, probe, read, require, save

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_STYLE = ROOT / "docs/default-style.md"
VIDEO = (".mp4", ".mov", ".m4v", ".mkv", ".webm")
MOST_VIDEOS = 12
FRAMES_PER_SHEET = 24
RULES = (5, 20)
MOST_QUESTIONS = 5


def finished_videos(folder):
    videos = sorted(
        p for p in folder.iterdir() if p.suffix.lower() in VIDEO and not p.is_symlink()
    )
    require(videos, "no finished videos to learn from; run 'vlog-cut learn default' for the default style")
    require(len(videos) <= MOST_VIDEOS, f"learn from at most {MOST_VIDEOS} videos at once")
    return videos


def cut_times(path):
    log = subprocess.run(
        ["ffmpeg", "-hide_banner", "-i", str(path), "-an", "-vf",
         "select='gt(scene,0.35)',showinfo", "-f", "null", "-"],
        capture_output=True, text=True, check=True,
    ).stderr
    return [round(float(t), 2) for t in re.findall(r"pts_time:([0-9.]+)", log)]


def spoken_words(path):
    from faster_whisper import WhisperModel

    model = WhisperModel(os.environ.get("CAMERA_MODEL", "large-v3"))
    segments, _ = model.transcribe(str(path), word_timestamps=True)
    return [[round(w.start, 2), round(w.end, 2), w.word.strip()] for s in segments for w in s.words]


def contact_sheet(path, seconds, out):
    rate = FRAMES_PER_SHEET / max(seconds, 1)
    ff("-y", "-i", path, "-an", "-vf", f"fps={rate:.5f},scale=240:-2,tile=6x4", "-frames:v", "1", out)
    require(out.is_file(), "missing contact sheet for " + path.name)


def measure(path, sheet):
    video = next(s for s in probe(path)["streams"] if s["codec_type"] == "video")
    seconds = float(probe(path)["format"]["duration"])
    cuts = cut_times(path)
    words = spoken_words(path)
    contact_sheet(path, seconds, sheet)
    return {
        "sha256": digest(path),
        "seconds": round(seconds, 2),
        "width": int(video["width"]),
        "height": int(video["height"]),
        "cuts": cuts,
        "cuts_per_minute": round(len(cuts) * 60 / seconds, 1),
        "average_shot_seconds": round(seconds / (len(cuts) + 1), 2),
        "words_per_minute": round(len(words) * 60 / seconds),
        "words": words,
        "sheet": sheet.name,
    }


def checked_taste(answer, facts):
    require(isinstance(answer, dict) and set(answer) == {"rules", "questions"}, "invalid taste answer")
    rules, questions = answer["rules"], answer["questions"]
    require(RULES[0] <= len(rules) <= RULES[1], f"taste needs {RULES[0]} to {RULES[1]} rules")
    for rule in rules:
        require(isinstance(rule.get("rule"), str) and 0 < len(rule["rule"]) <= 200, "rule must be one short line")
        seen = rule.get("seen")
        require(isinstance(seen, list) and seen, "every rule cites where it was seen: " + rule["rule"])
        for spot in seen:
            name = spot.get("video")
            require(name in facts, f"rule cites an unknown video: {name}")
            require(0 <= spot.get("at", -1) <= facts[name]["seconds"], f"rule cites a time outside {name}")
    require(len(questions) <= MOST_QUESTIONS, f"ask at most {MOST_QUESTIONS} questions")
    require(all(isinstance(q, str) and q.strip().endswith("?") for q in questions), "questions must be questions")
    return rules, questions


def ask_codex(taste_dir, sheets):
    check_login()
    prompt = (ROOT / "docs/taste.md").read_text()
    answer = taste_dir / "answer.json"
    pictures = [arg for sheet in sheets for arg in ("--image", str(sheet))]
    process = subprocess.run(
        ["codex", "exec", "--ephemeral", "--sandbox", "read-only", "--skip-git-repo-check",
         "--cd", str(taste_dir), "--output-last-message", str(answer), *pictures, "-"],
        input=prompt, cwd=taste_dir, text=True,
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3600, check=False,
    )
    require(process.returncode == 0 and answer.is_file(), f"Codex did not return a taste (exit {process.returncode})")
    return read(answer)


def style_page(rules, questions, facts):
    lines = [f"# Editing notes: learned from {len(facts)} of your videos ({date.today()})", ""]
    lines += [f"- {r['rule']} (seen in " + ", ".join(f"{s['video']} at {s['at']:g}s" for s in r["seen"]) + ")" for r in rules]
    if questions:
        lines += ["", "## Questions for you", "", *[f"- {q}" for q in questions]]
    lines += ["", "## Default style underneath", "", DEFAULT_STYLE.read_text().split("\n", 1)[1].strip()]
    return "\n".join(lines) + "\n"


def learn(folder, out):
    notes = out / "EDITING-NOTES.md"
    require(not notes.exists(), "EDITING-NOTES.md already exists; learn into a new folder")
    taste_dir = out / "taste"
    taste_dir.mkdir(exist_ok=False)
    facts = {}
    for video in finished_videos(folder):
        facts[video.name] = measure(video, taste_dir / (video.stem + ".jpg"))
        print("Watched", video.name, facts[video.name]["cuts_per_minute"], "cuts/min", flush=True)
    save(taste_dir / "facts.json", facts)
    rules, questions = checked_taste(ask_codex(taste_dir, [taste_dir / f["sheet"] for f in facts.values()]), facts)
    notes.write_text(style_page(rules, questions, facts))
    print(f"Learned {len(rules)} rules; questions for you: {len(questions)}.", notes, flush=True)
    return notes


def use_default(out):
    notes = out / "EDITING-NOTES.md"
    require(not notes.exists(), "EDITING-NOTES.md already exists")
    shutil.copyfile(DEFAULT_STYLE, notes)
    print("Using the default style:", notes, flush=True)
    return notes
