import os
import re
import subprocess
import xml.etree.ElementTree as ET

import opentimelineio as otio

from render import measure
from sheet import sheet
from sources import digest, probe, read, require, save


def tag(node, name, value=None, **attrs):
    child = ET.SubElement(node, name, attrs)
    if value is not None:
        child.text = str(value)
    return child


def rate(el):
    r = tag(el, "rate")
    tag(r, "timebase", 30)
    tag(r, "ntsc", "FALSE")


def sample(el, kind):
    sc = tag(el, "samplecharacteristics")
    if kind == "video":
        rate(sc)
        tag(sc, "width", 1080)
        tag(sc, "height", 1350)
        tag(sc, "anamorphic", "FALSE")
        tag(sc, "pixelaspectratio", "square")
        tag(sc, "fielddominance", "none")
    else:
        tag(sc, "depth", 24)
        tag(sc, "samplerate", 48000)


def xml(folder, shots, frames):
    media = folder / "media"
    media.mkdir(exist_ok=True)
    root = ET.Element("xmeml", version="5")
    sequence = tag(root, "sequence", id="sequence-1")
    tag(sequence, "name", "Vlog 4x5")
    tag(sequence, "duration", frames)
    rate(sequence)
    streams = tag(sequence, "media")
    for kind in ["video", "audio"]:
        section = tag(streams, kind)
        sample(tag(section, "format"), kind)
        track = tag(section, "track")

        for j, s in enumerate(
            shots if kind == "video" else [{"at": 0, "frames": frames}]
        ):
            src = (
                folder / "4x5" / f"shot{j:03}.mp4"
                if kind == "video"
                else folder / "mix.wav"
            )
            dest = media / src.name
            if not dest.exists():
                os.link(src, dest)
            require(digest(src) == digest(dest), "stale media")
            key = f"{kind}-{j + 1}"
            clip = tag(track, "clipitem", id="clip-" + key)
            tag(clip, "name", src.name)
            tag(clip, "duration", s["frames"])
            rate(clip)
            for k, v in [
                ("start", s["at"]),
                ("end", s["at"] + s["frames"]),
                ("in", 0),
                ("out", s["frames"]),
            ]:
                tag(clip, k, v)
            f = tag(clip, "file", id="file-" + key)
            tag(f, "name", src.name)
            tag(f, "pathurl", "media/" + src.name)
            rate(f)
            tag(f, "duration", s["frames"])
            stream = tag(tag(f, "media"), kind)
            sample(stream, kind)
            if kind == "audio":
                tag(stream, "channelcount", 2)
                st = tag(clip, "sourcetrack")
                tag(st, "mediatype", "audio")
                tag(st, "trackindex", 1)
    path = folder / "timeline.xml"
    ET.indent(root)
    path.write_bytes(
        b'<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n'
        + ET.tostring(root)
    )
    timeline = otio.adapters.read_from_file(str(path), adapter_name="fcp_xml")
    clips = list(timeline.find_clips())
    require(
        len(clips) == len(shots) + 1 and timeline.duration().to_frames() == frames,
        "XML import mismatch",
    )
    linked = {folder / c.media_reference.target_url for c in clips}
    require(linked == set(media.iterdir()), "media link mismatch")
    for c in clips:
        p = folder / c.media_reference.target_url
        require(
            abs(float(probe(p)["format"]["duration"]) - c.duration().to_seconds())
            < 0.035,
            "media length mismatch",
        )
    print("OTIO FCP7 import", len(clips), "linked", flush=True)


def stamp(seconds):
    ms = round(seconds * 1000)
    return (
        f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"
    )


def unexpected(hits, shots, seconds):
    problems = []
    for hit in hits:
        label, value = re.search(
            r"(black_start|freeze_start|silence_start):\s*([0-9.]+)", hit
        ).groups()
        t = float(value)
        if label == "freeze_start" and any(
            s["kind"] == "still"
            and s["at"] / 30 - 0.05 <= t < (s["at"] + s["frames"]) / 30
            for s in shots
        ):
            continue
        if t >= seconds - 0.45:
            continue
        problems.append(hit)
    return problems


def scan(path, shots, seconds):
    log = subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-hide_banner",
            "-xerror",
            "-i",
            str(path),
            "-vf",
            "blackdetect=d=0.08,freezedetect=n=-55dB:d=0.45",
            "-af",
            "silencedetect=n=-45dB:d=0.4",
            "-f",
            "null",
            "-",
        ],
        stderr=subprocess.PIPE,
        text=True,
        check=True,
    ).stderr
    hits = [
        x
        for x in log.splitlines()
        if any(y in x for y in ["black_start", "freeze_start", "silence_start"])
    ]
    path.with_suffix(".log").write_text("\n".join(hits))
    problems = unexpected(hits, shots, seconds)
    require(not problems, "review unexplained detector hits: " + str(problems))
    return hits


def title_report(folder, plan):
    """Say where each title landed, and why any was left out."""
    rows = []
    left_out = {size: read(folder / size / "titles.json") for size in ["4x5", "9x16"]}
    shots = [s for b in plan["beats"] for s in b["shots"]]
    for j, s in enumerate(shots):
        if not s.get("title"):
            continue
        title = s["title"]
        words = " ".join(t for t in [title["big"], title["small"]] if t)
        at = (s["at"] + title["from"]) / 30
        for size, reasons in left_out.items():
            result = "left out: " + reasons[str(j)] if str(j) in reasons else "placed"
            rows.append(f"* {at:.2f} · {title['style']} · {words} · {size} · {result}")
    rows += [
        "* left out: " + b["title_left_out"] for b in plan["beats"] if b.get("title_left_out")
    ]
    if not rows:
        return []
    note = "Titles are in the two movies. The Premiere media stays clean."
    return ["## Titles", *rows, note, ""]


def deliver(folder, plan, shots, cues):
    xml(folder, shots, plan["frames"])
    (folder / "subtitles.srt").write_text(
        "".join(
            f"{i}\n{stamp(a)} --> {stamp(b)}\n{text}\n\n"
            for i, (a, b, text) in enumerate(cues, 1)
        )
    )
    times = sorted(
        set(
            [0, 1, 2]
            + list(range(0, int(plan["frames"] / 30), 5))
            + [round((a + b) / 2, 2) for a, b, _ in cues]
            + [round((s["at"] + s["frames"] / 2) / 30, 2) for s in shots]
            + [round(plan["frames"] / 30 - t, 2) for t in [2.75, 2, 1, 0.3]]
        )
    )
    times = [t for t in times if 0 <= round(t * 30) < plan["frames"]]
    files = read(folder.parent / "inventory.json")["files"]
    report = [
        f"# Draft · {plan['frames'] / 30:.2f} s",
        f"{plan['used']:.2f} / {plan['pool']:.2f} seconds of unique usable narration ({plan['used'] / plan['pool']:.1%}).",
        "Counting one complete take per thought, including omitted thoughts. Pauses added at cuts are excluded.",
        f"Narration defaults to {plan['narration_speed']:g}x with pitch preserved; native reactions retain original speed.",
        "An approved instrumental is mixed quietly and drops out for live reactions." if plan["instrumental"] else "No instrumental was staged and selected.",
        f"Opened {len(files)} source files, indexed {len(plan['transcripts'])} audio tracks and accounted for {sum(plan['accounting'].values()):,} narration words. The edit has {len(shots)} shots and {len(cues)} captions.",
        "",
        "## What was left out",
        *["* " + r for r in plan["cuts"]],
        *[
            "* " + g["omit"].strip(".") + "."
            for b in read(folder.parent / "story.json")["beats"]
            for g in b["thoughts"]
            if g.get("omit")
        ],
        "",
        *title_report(folder, plan),
        "## Checks",
        "FCP7 read with OpenTimelineIO. Premiere import unverified.",
        "The 4:5 sequence uses clean picture trims and one stereo mix. Import subtitles.srt separately. The movie exports add the caption styling and end fade.",
    ]
    stats = {}
    for name in ["4x5", "9x16"]:
        path = folder / f"draft_{name}.mp4"
        loud, peak = measure(path)
        require(abs(loud + 14) <= 0.5 and peak <= -1, "final audio gate")
        hits = scan(path, shots, plan["frames"] / 30)
        stats[name] = {"lufs": loud, "dbtp": peak, "detector_events": len(hits)}
        report.append(
            f"{name} measured {loud} LUFS and {peak} dBTP. No unexplained freezes, black frames or silence."
        )
        sheet(path, times, 140, 9)
    report += [
        "",
        "## Frames for review",
        "Both crops sampled at these times in seconds. "
        + ", ".join(map(str, times))
        + ".",
        "",
        "## Source decisions",
    ]
    for b in plan["beats"]:
        report += ["", f"### {b['id']} · {b['phase']}"]
        for line in b["lines"]:
            report.append(
                f"* {line['at'] / 30:.2f} · {line['file']} {line['start']:.2f} to {line['end']:.2f} · {line['speed']:g}x; {len(line['gap_cuts'])} measured trims (including {len(line['removed_words'])} reviewed speech removals) · {line['text']}"
            )
            for pause in line.get("pause_review", []):
                report.append(
                    f"  * Retained pause {pause['source_start']:.3f}–{pause['source_end']:.3f}s source, "
                    f"{pause['finished_seconds']:.3f}s finished: {pause['reason']}"
                )
        for a, stop, text in b.get("live_cues", []):
            report.append(f"* {a:.2f} to {stop:.2f} · Live sound · {text}")
        for s in b["shots"]:
            span = (
                f"held {s['frames'] / 30:.2f} s"
                if s["kind"] == "still"
                else f"{s['in']:.2f} to {s['in'] + s['frames'] / 30:.2f}"
            )
            report.append(f"* {s['at'] / 30:.2f} · {s['file']} · {span} · {s['sound']}")
    (folder / "EDIT.md").write_text("\n".join(report) + "\n")
    save(
        folder / "review.json",
        {
            "timestamp_seconds": times,
            "media": stats,
            "shots": len(shots),
            "subtitles": len(cues),
            "frames": plan["frames"],
            "word_review": plan["accounting"],
            "import_reader": "OpenTimelineIO",
            "premiere_verified": False,
        },
    )
    print("Review sheets and logs in", folder)
