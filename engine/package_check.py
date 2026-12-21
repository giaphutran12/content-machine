"""Check the actual moved package with just its media and public deliverables."""

import re
import shutil
import tempfile
from pathlib import Path
from xml.etree import ElementTree as ET

import opentimelineio as otio

from render import measure
from sources import digest, probe, read, require, save
from story import FPS

PACKAGE = (
    "draft_4x5.mp4",
    "draft_9x16.mp4",
    "timeline.xml",
    "subtitles.srt",
    "EDIT.md",
)
HASH_FILE = "checksums.json"


def _millis(t):
    h, m, s, ms = map(int, re.split("[:,]", t))
    require(m < 60 and s < 60, "invalid subtitle timestamp")
    return ((h * 60 + m) * 60 + s) * 1000 + ms


def subtitles(path, frames):
    entries = path.read_text().strip().split("\n\n")
    end = 0
    stamp = r"(\d{2}:\d{2}:\d{2},\d{3})"
    for i, entry in enumerate(entries, 1):
        lines = entry.splitlines()
        require(len(lines) == 3 and lines[0] == str(i), f"invalid subtitle {i}")
        m = re.fullmatch(stamp + " --> " + stamp, lines[1])
        require(m and 1 <= len(lines[2].split()) <= 7, f"invalid subtitle {i}")
        a, b = map(_millis, m.groups())
        require(
            end <= a < b <= round(frames * 1000 / FPS),
            f"subtitle overlap or outside timeline {i}",
        )
        end = b
    return len(entries)


def check_video(path, frames, size, audio):
    streams = probe(path)["streams"]
    video = [r for r in streams if r["codec_type"] == "video"]
    sound = [r for r in streams if r["codec_type"] == "audio"]
    require(
        len(video) == 1 and len(sound) == int(audio), "stream count drift " + path.name
    )
    v = video[0]
    require(
        v["codec_name"] == "h264"
        and (v["width"], v["height"]) == size
        and v["avg_frame_rate"] == f"{FPS}/1"
        and int(v["nb_frames"]) == frames,
        "picture mismatch " + path.name,
    )
    if audio:
        a = sound[0]
        require(
            int(a["sample_rate"]) == 48000
            and a["channels"] == 2
            and abs(float(a["duration"]) - frames / FPS) < 0.035,
            "audio drift " + path.name,
        )
        loud, peak = measure(path)
        require(abs(loud + 14) <= 0.5 and peak <= -1, "loudness gate " + path.name)
        return {"lufs": loud, "dbtp": peak}


def linked_files(folder):
    file = folder / "timeline.xml"
    doc = ET.parse(file).getroot()
    require(
        doc.tag == "xmeml"
        and doc.get("version") == "5"
        and len(doc.findall("sequence")) == 1,
        "expected a single FCP7 sequence",
    )
    seq = doc.find("sequence")
    frames = int(seq.findtext("duration"))
    require(
        frames > 0
        and seq.findtext("rate/timebase") == str(FPS)
        and seq.findtext("rate/ntsc") == "FALSE",
        "wrong sequence rate",
    )
    links = {}
    for kind in ("video", "audio"):
        tracks = seq.findall(f"media/{kind}/track")
        require(len(tracks) == 1, "missing or extra " + kind + " track")
        clips = tracks[0].findall("clipitem")
        require(clips and (kind == "video" or len(clips) == 1), "invalid track length")
        pos = 0
        for index, c in enumerate(clips):
            ref = c.findtext("file/pathurl")
            expected = (
                f"media/shot{index:03}.mp4" if kind == "video" else "media/mix.wav"
            )
            require(
                ref == expected and ref not in links, "nonrelative or wrong media link"
            )
            src = folder / ref
            require(
                src.is_file() and not src.is_symlink() and not src.parent.is_symlink(),
                "missing or indirect media link " + expected,
            )
            a, b, i, o, d = [
                int(c.findtext(k)) for k in ["start", "end", "in", "out", "duration"]
            ]
            require(
                a == pos < b
                and i == 0
                and b - a == o == d == int(c.findtext("file/duration"))
                and all(
                    c.findtext(k + "rate/timebase") == str(FPS) for k in ("", "file/")
                ),
                "gap, overlap or trim mismatch " + expected,
            )
            links[ref] = d
            pos = b
        require(pos == frames, "incomplete " + kind + " track")
    actual = {
        f.relative_to(folder).as_posix()
        for f in (folder / "media").iterdir()
        if f.name != ".DS_Store"
    }
    require(set(links) == actual, "extra or missing media")
    imported = otio.adapters.read_from_file(str(file), adapter_name="fcp_xml")
    clips = list(imported.find_clips())
    require(
        len(clips) == len(links)
        and imported.duration().to_frames() == frames
        and {c.media_reference.target_url: c.duration().to_frames() for c in clips}
        == links,
        "OpenTimelineIO import mismatch",
    )
    return frames, links


def verify_package(folder):
    folder = folder.resolve()
    require(folder.is_dir(), "expected the package folder")
    for name in (*PACKAGE, HASH_FILE):
        require(
            (folder / name).is_file() and not (folder / name).is_symlink(),
            "missing deliverable " + name,
        )
    frames, links = linked_files(folder)
    manifest = read(folder / HASH_FILE)
    require(set(manifest) == set(PACKAGE) | set(links), "wrong checksum list")
    for file, sha in manifest.items():
        require(digest(folder / file) == sha, "file changed " + file)
    for file, n in links.items():
        if file.endswith(".mp4"):
            check_video(folder / file, n, (1080, 1350), False)
        else:
            streams = probe(folder / file)["streams"]
            require(
                len(streams) == 1
                and streams[0]["codec_name"] == "pcm_s24le"
                and int(streams[0]["duration_ts"]) == n * (48000 // FPS)
                and int(streams[0]["sample_rate"]) == 48000
                and streams[0]["channels"] == 2,
                "incorrect stereo edit mix",
            )
    counts = subtitles(folder / "subtitles.srt", frames)
    levels = {
        name: check_video(folder / f"draft_{name}.mp4", frames, size, True)
        for name, size in [("4x5", (1080, 1350)), ("9x16", (1080, 1920))]
    }
    print(
        f"Checked {frames} frames, {counts} captions and {len(links)} relative links. OpenTimelineIO import passed.",
        flush=True,
    )
    print("Verified package", folder, flush=True)
    return {"frames": frames, "subtitles": counts, "links": len(links), "audio": levels}


def export_package(folder, dest):
    require(
        not dest.exists(), "choose a new output folder, never overwrite a delivered cut"
    )
    require(read(folder / "finished.json"), "no finished render")
    manifest = read(folder / "finished.json")
    names = [
        *PACKAGE,
        *(
            n
            for n in manifest
            if re.fullmatch(r"media/(?:shot\d{3,}\.mp4|mix\.wav)", n)
        ),
    ]
    dest.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".vlog-", dir=dest.parent) as staging:
        staged = Path(staging) / "draft"
        (staged / "media").mkdir(parents=True)
        for name in names:
            src = folder / name
            require(
                not src.is_symlink()
                and src.is_file()
                and manifest.get(name) == digest(src),
                "changed render " + name,
            )
            shutil.copyfile(src, staged / name)
        save(staged / HASH_FILE, {name: manifest[name] for name in names})
        receipt = verify_package(staged)
        staged.rename(dest)
    print("Exported", dest, flush=True)
    return receipt
