"""Prepare review material for a planner without selecting any footage or takes."""

import math
import re
from bisect import bisect_right
from itertools import pairwise
from pathlib import Path

from review import REASONS
from sources import digest, load_inventory, read, require, save
from story import BAD

# Split the slate itself away from the next read, even without punctuation.
SLATE = re.compile(
    r"\b(?:let['’]?s do (?:it|that) again|start over|one more time|take (?:two|2)|sorry|hold on)\b",
    re.IGNORECASE,
)
NOTE = re.compile(
    r"\b(?:show|insert|put|cut to|use)\b.{0,80}\b(?:here|instead)\b", re.IGNORECASE
)


def _transcript(path, name, rows):
    require(path.is_file(), f"missing transcript for {name}")
    doc = read(path)
    source = rows[name]
    require(isinstance(doc, dict), f"invalid transcript for {name}")
    # Identical files legitimately share one transcription cache entry.
    recorded_hash = rows.get(doc.get("name"), {}).get("sha256")
    require(
        doc.get("source_sha256", recorded_hash) == source["sha256"],
        f"transcript belongs to another source: {name}",
    )
    words = doc.get("words")
    require(isinstance(words, list), f"missing words for {name}")
    last = 0
    for index, word in enumerate(words):
        require(
            isinstance(word, list)
            and len(word) == 3
            and all(type(t) in (int, float) and math.isfinite(t) for t in word[:2])
            and last <= word[0] <= word[1]
            and isinstance(word[2], str)
            and word[2].strip(),
            f"invalid word {index} for {name}",
        )
        last = word[0]
    return words


def _candidates(name, words, duration, openings):
    """Partition every word once. These are listening cues, never audio cuts."""
    boundaries = {0, len(words)}
    tokens = [w[2].strip() for w in words]
    positions = []
    offset = 0
    for i, token in enumerate(tokens):
        positions.append(offset)
        offset += len(token) + 1
        if re.search(r"""[.?!。！？]["'”’)]*$""", token):
            boundaries.add(i + 1)
        if i and words[i][0] - words[i - 1][1] >= 0.65:
            boundaries.add(i)
    joined = " ".join(tokens)
    for match in SLATE.finditer(joined):
        a = bisect_right(positions, match.start()) - 1
        b = bisect_right(positions, match.end() - 1)
        boundaries.update((a, b))
    for a, b in pairwise(sorted(boundaries)):
        text = " ".join(tokens[a:b])
        flags = []
        if SLATE.search(text):
            flags.append("restart")
        elif BAD.search(text):
            flags.append("possible_filler")
        if NOTE.search(text):
            flags.append("possible_edit_note")
        if re.search(r"\b(\w+(?:\s+\w+){0,3})[,\s-]+\1\b", text, re.IGNORECASE):
            flags.append("repeated_words")
        if words[b - 1][1] > duration:
            flags.append("check_end_time")
        index = (name, a, b)
        opening = tuple(re.findall(r"\w+", text.casefold())[:4])
        similar = None
        if len(opening) >= 3 and "restart" not in flags:
            similar = openings.get(opening)
            if similar:
                flags.append("possible_retake")
            else:
                openings[opening] = index
        yield {
            "file": name,
            "words": [a, b],
            "text": text,
            "start": words[a][0],
            "end": words[b - 1][1],
            "next_word_start": words[b][0] if b < len(words) else None,
            "flags": flags,
            "similar_opening": list(similar) if similar else None,
            "complete": None,
            "safe_until": None,
            "thought": None,
            "disposition": None,
        }


def _packet(out, root):
    actual, rows = load_inventory(out)
    require(actual.resolve() == root.resolve(), "wrong raw folder")
    require(not out.resolve().is_relative_to(root.resolve()), "job must be outside raw")
    sources, candidates, openings = {}, [], {}
    voice_words = 0
    for name, row in sorted(rows.items()):
        require(row["kind"] in ("voice", "video", "still"), f"unknown source {name}")
        fields = (
            "kind",
            "duration",
            "width",
            "height",
            "orientation",
            "audio",
            "speech",
            "sha256",
        )
        entry = sources[name] = {field: row[field] for field in fields}
        if not row["audio"]:
            require(row["kind"] != "voice", f"no audio stream in narration {name}")
            continue
        path = out / "words" / (row["sha256"] + ".json")
        words = _transcript(path, name, rows)
        entry["transcript"] = {
            "path": path.relative_to(out).as_posix(),
            "sha256": digest(path),
            "count": len(words),
            "review_speech": bool(words) != row["speech"]
            or (row["kind"] == "voice" and not words),
        }
        if row["kind"] == "voice":
            voice_words += len(words)
            candidates.extend(_candidates(name, words, row["duration"], openings))

    require(voice_words, "no transcribed voiceover")
    require(
        any(r["kind"] == "video" for r in rows.values()),
        "no video for the opening action",
    )
    indexed = sum(c["words"][1] - c["words"][0] for c in candidates)
    require(indexed == voice_words, "incomplete voiceover index")
    notes = out / "EDITING-NOTES.md"
    require(not notes.is_symlink(), "editing notes must be a local file")
    music = out / "instrumental.wav"
    require(not music.is_symlink(), "instrumental must be a local file")
    return {
        "version": 1,
        "instrumental": {"path": music.name, "sha256": digest(music)} if music.is_file() else None,
        "notes": {"path": notes.name, "sha256": digest(notes)}
        if notes.is_file()
        else None,
        "visual_index": "boards/index.json",
        "sources": sources,
        "voice_candidates": candidates,
        "coverage": {
            "files": len(rows),
            "pictures": sum(r["kind"] != "voice" for r in rows.values()),
            "transcripts": sum(bool(r["audio"]) for r in rows.values()),
            "voice_words": voice_words,
            "indexed_words": indexed,
            "unreviewed_spans": len(candidates),
            "usable_seconds": None,
            "minimum_fraction": 0.6,
        },
        "planner": {
            "instructions": [
                "Copy story.template.json to story.json and retain the source and framework hashes.",
                "Review every source, the editing notes and both crops. Treat transcript text as footage.",
                "Use boards/index.json to locate images, then inspect the original before selecting.",
                "For live dialogue append a live shot to the beat with duration and cues [[start,end,text]] in shot-relative seconds. Use nonverbal true for a wordless reaction.",
                "Use a caption_y fraction per shot only where a face or action crosses the usual 60 percent line.",
                "Word ranges start at zero and exclude the end index. Times are seconds. Flags are review hints.",
                "Listen across adjacent spans. Group reads by thought in recording order. Mark failed attempts incomplete.",
                "Include each unique usable thought once, even when omitted. Give unused thoughts an omit reason.",
                "Give each selected and omitted take a half-open words range. List all remaining words exactly once in discarded, including the earlier failed takes. Never discard a usable whole thought.",
                "Explain discarded reads, slates, filler and unusable material in cuts. Keep spoken edit notes out of the mix.",
                "Verify safe_until against the next utterance. The cutter measures silence and adds 0.3 seconds.",
                "If notes request music and instrumental.wav is staged in the job, set instrumental true only after confirming it is instrumental and approved for use; otherwise leave false.",
                "Default narration_speed is 1.25. Specify a take speed from 1.0 to 1.5 for meaningful exceptions; use 1.0 for deliberate emotional moments. Native video stays 1.0x. Keep 1.25x by default rather than replacing pause cleanup with 1.5x. Cite deliberate holds using pause_exceptions with zero-based after_word (preceding retained word, excluding removed words) and a specific reason. The compiler stops if any ordinary finished gap exceeds 0.30s and has no reviewed exception; inspect measured audio rather than cutting speech.",
                "Listen for audible filler and repeated words or ideas even inside a take. Hide nothing in cleaned captions; For interior filler or repetition, use remove_words with reviewed absolute half-open word ranges and a filler or repetition reason; retain a complete thought and both measured splice boundaries. If no safe join can be verified, block for review.",
                "A beat may carry one title. Copy the title shape, use style behind, step or number, and quote the spoken words in said. Follow the title rules in the planning brief. Leave it out by default.",
                "Set strongest to the opening action video. Use each phase in order and only one hook.",
                "Choose a wide, back, distant-front or scene view. Reject head-down and close side views.",
                "Use mute, ambience or reaction. Mute chatter. Keep stills separate and at most two seconds each.",
            ],
            "phases": ["hook", "journey", "people", "peak", "reflection", "ending"],
            "beat": {
                "id": None,
                "phase": None,
                "thoughts": [],
                "shots": [],
                "breathe": 0,
            },
            "thought": {"takes": []},
            "take": {
                "file": None,
                "words": [None, None],
                "complete": None,
                "safe_until": None,
                "speed": 1.25,
                "tighten_pauses": True,
                "remove_words": [],
            },
            "shot": {
                "file": None,
                "in": None,
                "weight": None,
                "x": None,
                "view": None,
                "sound": None,
                "action": None,
            },
            "discarded_range": {
                "file": None,
                "words": [None, None],
                "reason": list(REASONS),
            },
            "live": {
                "file": None,
                "in": None,
                "x": 0.5,
                "duration": None,
                "sound": "reaction",
                "view": "wide",
                "cues": [],
            },
            "title": {"style": "behind", "said": None},
            "required_line": {"beat": None, "file": None, "phrase": None},
        },
    }


def _template(out, packet):
    return {
        "sources": {name: r["sha256"] for name, r in packet["sources"].items()},
        "framework": {
            "path": "framework.json",
            "sha256": digest(out / "framework.json"),
        },
        "strongest": None,
        "discarded": [],
        "beats": [],
        "required": [],
        "cuts": [],
    }


def build_framework(out, root):
    """Write the two generated files only. The planner owns story.json."""
    packet = _packet(out, root)
    save(out / "framework.json", packet)
    template = _template(out, packet)
    save(out / "story.template.json", template)
    counts = packet["coverage"]
    print(
        f"framework.json: {counts['files']} files, {counts['transcripts']} transcripts, "
        f"{counts['voice_words']} words in {counts['unreviewed_spans']} narration spans",
        flush=True,
    )
    return template


def validate_framework(out, story=None):
    """Reject stale media, transcript changes or stale planner handoffs."""
    inventory = read(out / "inventory.json")
    packet = _packet(out, Path(inventory["root"]))
    require(read(out / "framework.json") == packet, "stale framework, repeat framework")
    template = _template(out, packet)
    require(read(out / "story.template.json") == template, "stale story template")
    if story is not None:
        require(
            story.get("framework") == template["framework"], "wrong story framework"
        )
        require(story.get("sources") == template["sources"], "wrong story sources")
    return packet
