"""Account for the whole read, including speech intentionally left on the floor."""

import re
from collections import Counter

from sources import require

REASONS = (
    "alternate",
    "restart",
    "filler",
    "repetition",
    "slate",
    "direction",
    "withdrawn",
    "unusable",
)
SLATE = re.compile(
    r"\b(?:let['’]?s do (?:it|that) again|do it again[,.]? do it again|start over|one more time|take (?:two|2)|sorry|hold on|let['’]?s skip to|we can cross out)\b",
    re.IGNORECASE,
)
DIRECTION = re.compile(
    r"\b(?:show|insert|put|cut to|use)\b.{0,70}\b(?:here|instead)\b", re.IGNORECASE
)


def check_words(story, transcripts, selected):
    """Every ASR index must have one disposition. Seconds still come from audio."""
    tally = Counter()
    seen = {name: bytearray(len(words)) for name, words in transcripts.items()}

    def claim(name, span, label):
        require(name in seen, "unknown narration source")
        a, b = span
        require(
            type(a) is int and type(b) is int and 0 <= a < b <= len(seen[name]),
            "invalid review range",
        )
        require(not any(seen[name][a:b]), f"double-counted narration words {a} to {b}")
        seen[name][a:b] = b"1" * (b - a)
        tally[label] += b - a

    for take, omitted in selected:
        require(
            "words" in take, "cite source words for each selected or omitted thought"
        )
        name = take["file"]
        a, b = take["words"]
        label = "omitted" if omitted else "kept"
        pos = a
        for item in take.get("remove_words", []):
            i, j = item["words"]
            require(pos < i < j < b and item["reason"] in ("filler", "repetition"),
                    "invalid interior removal")
            claim(name, [pos, i], label)
            claim(name, [i, j], item["reason"])
            pos = j
        claim(name, [pos, b], label)
        source = transcripts[name][a:b]
        require(
            source[0][0] < take["end"]
            and source[-1][1] > take["start"]
            and all(
                x < take["end"] + 0.18 and y >= take["start"] - 0.18
                for x, y, _ in source[1:-1]
            ),
            "word range does not refer to selected audio",
        )
    for item in story.get("discarded", []):
        reason = item["reason"]
        require(reason in REASONS, "unrecognized reason for unused read")
        claim(item["file"], item["words"], reason)
    for name, bits in seen.items():
        if 0 in bits:
            raise ValueError(
                f"narration not fully reviewed in {name}, starting at word {bits.index(0)}"
            )
    return dict(tally)


def check_spoken(words, start, end):
    # Scan the recording even if the planner cleaned up the words on screen.
    spoken = " ".join(text for x, y, text in words if start <= (x + y) * 0.5 < end)
    require(
        not SLATE.search(spoken) and not DIRECTION.search(spoken),
        f"retake instruction or edit note in selected audio near {start:g}s",
    )
    require(not re.search(r"\b(?:u+m+|u+h+|erm)\b", spoken, re.IGNORECASE),
            f"audible filler in selected audio near {start:g}s")
    return spoken
