import math
import re
from difflib import SequenceMatcher
from pathlib import Path

from pacing import DEFAULT_SPEED, approved_pauses, check_pauses, elapsed, quiet_gaps, removal_cuts, speed
from review import check_spoken, check_words
from sources import digest, load_inventory, np, pcm, read, require
from titles import check_sequence, schedule

FPS = 30
BAD = re.compile(
    r"\b(?:sorry|u+h+|u+m+|erm|let['’]?s do (?:it|that) again|take (?:two|2)|start over|hold on|you know(?! what (?:I|they))|I mean|let['’]s skip to|we can cross out)\b|\w-\s",
    re.IGNORECASE,
)


def pick(takes):
    # Candidates in recording order. A restart can itself be abandoned.
    for t in reversed(takes):
        if t.get("complete") is True and not BAD.search(t["text"]):
            return t
    raise ValueError("no clean complete take")


def levels(samples):
    x = samples[: len(samples) // 160 * 160].reshape(-1, 160)
    return 10 * np.log10(1e-10 + (x * x).mean(axis=1))


def silence(db, end):
    # 10 ms RMS bins, 60 ms of sustained room level. Never fall back to ASR.
    threshold = min(-26, max(-52, float(np.percentile(db, 10)) + 8))
    start = math.ceil(100 * end)
    for i in range(start, min(len(db) - 5, start + 180)):
        if np.mean(db[i : i + 6]) <= threshold and max(db[i : i + 6]) <= threshold + 4:
            return i / 100
    raise ValueError(f"no measured pause after {end}s, review line")


def phrases(words):
    n = len(words)
    if n <= 7:
        return [words]
    choices = range(3, min(7, n - 3) + 1)
    k = max(
        choices,
        key=lambda i: (
            words[i - 1][-1] in ",.!?",
            words[i - 1].lower()
            not in ["a", "the", "of", "to", "and", "my", "for", "from", "in"],
            -abs(i - n / math.ceil(n / 6)),
        ),
    )
    return [words[:k]] + phrases(words[k:])


def cues(t, offset, quiet, cuts=(), rate=1):
    words = t["text"].split()
    if "phrases" in t:
        groups = [phrase.split() for phrase in t["phrases"]]
        require(
            [w for g in groups for w in g] == words
            and all(1 <= len(g) <= 7 for g in groups),
            "phrases must reproduce the take",
        )
    else:
        groups = phrases(words)
    timing = t.get("timing")
    require(timing, "missing source word times")
    if timing:
        require(
            len(timing) == sum(map(len, groups))
            and timing == sorted(timing)
            and t["start"] <= timing[0]
            and timing[-1] < quiet,
            "invalid reviewed word timings " + t["text"],
        )
    i = 0
    for group in groups:
        a = timing[i]
        i += len(group)
        b = timing[i] if i < len(timing) else quiet + 0.16
        yield [offset + elapsed(a, t["start"], cuts, rate),
               offset + elapsed(b, t["start"], cuts, rate), " ".join(group)]


def resolve_candidate(t, transcripts):
    """Allow a planner to cite half-open word indexes instead of retyping the read."""
    if "words" not in t:
        return t
    a, b = t["words"]
    words = transcripts[t["file"]]
    require(0 <= a < b <= len(words), "word range out of bounds")
    removed = t.get("remove_words", [])
    require(isinstance(removed, list), "remove_words must be a list")
    skip = set()
    prior = a
    for item in removed:
        i, j = item["words"]
        require(type(i) is int and type(j) is int and prior < i < j < b
                and item["reason"] in ("filler", "repetition"), "invalid interior removal")
        skip.update(range(i, j))
        prior = j
    selected = [words[i] for i in range(a, b) if i not in skip]
    return dict(
        t,
        text=t.get("text", " ".join(w[2] for w in selected)),
        timing=t.get("timing", [w[0] for w in selected]),
        start=t.get("start", max(0, selected[0][0] - 0.06)),
        end=t.get("end", selected[-1][1]),
    )


def _shot_fields(shot, files):
    name = shot["file"]
    r = files[name]
    require(
        0 <= shot["x"] <= 1
        and 0 <= shot.get("x_end", shot["x"]) <= 1
        and 0 <= shot.get("y", 0.5) <= 1,
        "bad crop",
    )
    prior = 0
    require(len(shot.get("pan", [])) <= 10, "too many tracking points")
    for part, position in shot.get("pan", []):
        require(
            0 < part < 1 and part > prior and 0 <= position <= 1, "bad tracking point"
        )
        prior = part
    require(1 <= shot.get("zoom", 1) <= 2, "unsafe enlargement")
    require(0.23 <= shot.get("caption_y", 0.60) <= 0.62, "unsafe caption position")
    require(
        shot["view"] in ("wide", "back", "distant-front", "scene"),
        "unsafe view " + name,
    )
    require(shot["sound"] in ("mute", "ambience", "reaction"), "unapproved audio")
    require(shot["sound"] == "mute" or r["audio"], "missing native sound")
    return r


def _reserve(ranges, name, start, duration, maximum):
    end = start + duration
    require(
        start >= 0 and duration > 0 and end <= maximum + 1e-7,
        f"{name} range {start:.2f} to {end:.2f} outside source",
    )
    require(
        not any(
            start < y - 1e-7 and end > x + 1e-7 for x, y in ranges.setdefault(name, [])
        ),
        "repeated shot " + name,
    )
    ranges[name].append((start, end))


def _live(shot, files, frame, ranges):
    """Play a short, synchronous camera reaction after a completed thought."""
    r = _shot_fields(shot, files)
    n = round(shot["duration"] * FPS)
    require(
        r["kind"] == "video" and shot["sound"] == "reaction" and n > 0,
        "live sound must be a video reaction",
    )
    _reserve(ranges, shot["file"], shot["in"], n / FPS, r["duration"])
    native = []
    prior = 0
    for a, b, text in shot.get("cues", []):
        require(
            0 <= prior <= a < b <= n / FPS
            and 1 <= len(text.split()) <= 7
            and not BAD.search(text),
            "invalid live caption",
        )
        native.append([frame / FPS + a, frame / FPS + b, text])
        prior = b
    require(
        native or shot.get("nonverbal") is True, "caption live speech or mark nonverbal"
    )
    return dict(shot, at=frame, frames=n, kind="video", live=True), native


def timeline(plan):
    shots = [s for beat in plan["beats"] for s in beat["shots"]]
    lines = [line for beat in plan["beats"] for line in beat["lines"]]
    subs = sorted(
        [c for line in lines for c in line["cues"]]
        + [c for beat in plan["beats"] for c in beat.get("live_cues", [])]
    )
    prior = 0
    prior_time = 0
    for a, b, text in subs:
        require(
            prior_time <= a + 1e-7
            and prior <= round(a * FPS) < round(b * FPS) <= plan["frames"]
            and 1 <= len(text.split()) <= 7,
            "overlapping, empty or unsafe captions",
        )
        prior = round(b * FPS)
        prior_time = b
    return shots, lines, subs


def compile_story(out, story, decision_file=None):
    root, files = load_inventory(out)
    stamps = {}
    transcripts = {}
    for name, r in files.items():
        if r["audio"]:
            p = out / "words" / (r["sha256"] + ".json")
            require(p.exists(), "missing transcript " + name)
            stamps[name] = digest(p)
            if r["kind"] == "voice":
                transcripts[name] = read(p)["words"]
    require(
        story["cuts"]
        and isinstance(story["cuts"], list)
        and all(isinstance(reason, str) and reason.strip() for reason in story["cuts"]),
        "account for alternate takes, unusable speech and omissions",
    )
    require(
        story["sources"] == {n: r["sha256"] for n, r in files.items()},
        "wrong source manifest",
    )
    default_rate = speed(story.get("narration_speed", DEFAULT_SPEED))
    selected = []
    pool = used = frame = 0
    beats = []
    db = {}
    ranges = {}
    previous = None
    ids = set()
    requested_titles = []
    phases = ["hook", "journey", "people", "peak", "reflection", "ending"]
    sequence = []
    for b in story["beats"]:
        key = b["id"]
        require(
            (type(key) is int or isinstance(key, str) and key.strip()),
            "missing beat id",
        )
        require(key not in ids, "duplicate beat")
        ids.add(key)
        lines = []
        spoken_takes = []
        begin = frame
        for group in b["thoughts"]:
            if "omit" in group:
                require(
                    isinstance(group["omit"], str) and group["omit"].strip(),
                    "missing omission reason",
                )
            takes = [resolve_candidate(t, transcripts) for t in group["takes"]]
            t = pick(takes)
            for candidate in takes:
                if candidate.get("complete") and candidate["file"] == t["file"]:
                    require(
                        candidate["start"] <= t["start"]
                        or BAD.search(candidate["text"]),
                        "candidates must be chronological",
                    )
            name = t["file"]
            a, e = t["start"], t["end"]
            require(
                files[name]["kind"] == "voice"
                and 0 <= a < e <= files[name]["duration"],
                f"bad VO {key}",
            )
            require(
                t["text"].strip().endswith((".", "?", "!")),
                "unfinished thought " + str(key),
            )
            require(
                len(t["timing"]) == len(t["text"].split())
                and t["timing"][-1] < e
                and "\n" not in t["text"],
                "word list does not cover thought",
            )
            require(
                a <= t["timing"][0] < a + 0.45
                and e <= t["safe_until"] <= files[name]["duration"],
                "unverified voice boundary",
            )
            removed = t.get("remove_words", [])
            skipped = {i for item in removed for i in range(*item["words"])}
            removed_duration = sum(transcripts[name][j - 1][1] - transcripts[name][i][0]
                                   for item in removed for i, j in [item["words"]])
            spoken = " ".join(
                w for i, (x, y, w) in enumerate(transcripts[name])
                if x < e + 0.1 and y > a and i not in skipped
            )
            tokens = lambda text: re.findall(r"\w+", text.casefold())
            score = SequenceMatcher(None, tokens(t["text"]), tokens(spoken)).ratio()
            require(
                score >= 0.58 or (len(tokens(t["text"])) <= 4 and score >= 0.25),
                "voice does not match transcript: " + t["text"],
            )
            selected.append((t, bool(group.get("omit"))))
            pool += e - a - removed_duration
            require(
                not any(a < y and e > x for x, y in ranges.setdefault(name, [])),
                "reused VO",
            )
            ranges[name].append((a, e))
            if group.get("omit"):
                continue
            if name not in db:
                db[name] = levels(pcm(root / name))
            quiet = silence(db[name], e)
            require(
                quiet + 0.06 <= t["safe_until"],
                f"{key}: pause crosses next word ({quiet}, {e})",
            )
            edits = removal_cuts(db[name], transcripts[name], removed)
            # Every retained spoken span must pass the same audio-source review.
            kept = [a] + [p for pair in edits for p in pair] + [quiet]
            for left, right in zip(kept[::2], kept[1::2]):
                check_spoken(transcripts[name], left, right)
            rate = speed(t.get("speed", default_rate))
            word_list = [w for i, w in enumerate(transcripts[name]) if w[0] >= a and w[1] <= e and i not in skipped]
            require(type(t.get("tighten_pauses", True)) is bool, "tighten_pauses must be boolean")
            approved = approved_pauses(word_list, t.get("pause_exceptions", []))
            protected = [(word_list[i][1], word_list[i + 1][0]) for i in approved]
            gaps = quiet_gaps(db[name], word_list, excluded=edits + protected) if t.get("tighten_pauses", True) else []
            cuts = sorted(edits + gaps)
            try:
                pause_review = check_pauses(word_list, cuts, rate, approved)
            except ValueError as exc:
                raise ValueError(f"{name}: {exc}") from exc
            used += e - a - removed_duration
            spoken_takes.append(t)
            lines.append(
                {
                    "file": name,
                    "start": a,
                    "end": quiet + 0.30,
                    "silence": quiet,
                    "safe_until": t["safe_until"],
                    "spoken_end": e,
                    "speed": rate,
                    "gap_cuts": cuts,
                    "pause_review": pause_review,
                    "removed_words": removed,
                    "at": frame,
                    "text": t["text"],
                    "cues": list(cues(t, frame / FPS, quiet, cuts, rate)),
                }
            )
            frame += math.ceil(elapsed(quiet + 0.30, a, cuts, rate) * FPS)
        require(lines, "empty beat " + str(key))
        if not sequence or sequence[-1] != b["phase"]:
            sequence.append(b["phase"])
        elif b["phase"] == "hook":
            raise ValueError("only one hook")
        frame += round(b.get("breathe", 0) * FPS)
        require(0 <= b.get("breathe", 0) <= 3, "breath outside 0..3")
        shots = []
        pos = begin
        require(
            b["shots"] and all(s["weight"] > 0 for s in b["shots"]), "invalid weights"
        )
        weights = sum(s["weight"] for s in b["shots"])
        total = 0
        for s in b["shots"]:
            total += s["weight"]
            stop = begin + round((frame - begin) * total / weights)
            d = (stop - pos) / FPS
            name = s["file"]
            require("title" not in s, "put the title on the beat, not the shot")
            r = _shot_fields(s, files)
            kind = r["kind"]
            a = s["in"]
            require(d > 0 and a >= 0, "bad shot")
            if pos == 0:
                require(
                    kind == "video"
                    and s["action"] is True
                    and name == story["strongest"],
                    "bad hook",
                )
            if kind == "still":
                require(
                    d <= 2 and previous != "still" and a == 0 and s["sound"] == "mute",
                    "still violation",
                )
            else:
                require(kind == "video", "voice cannot be a picture shot")
                _reserve(ranges, name, a, d, r["duration"])
            previous = kind
            shots.append(dict(s, at=pos, frames=stop - pos, kind=kind))
            pos = stop
        require(pos == frame, "uncovered beat")
        title_left_out = None
        if b.get("title"):
            requested_titles.append(b["title"])
            titled, title = schedule(b["title"], lines, spoken_takes, shots)
            if titled:
                titled["title"] = title
            else:
                title_left_out = title
        live_cues = []
        for live in b.get("live", []):
            shot, captions = _live(live, files, frame, ranges)
            shots.append(shot)
            frame += shot["frames"]
            live_cues.extend(captions)
            previous = "video"
        beats.append(
            {
                "id": key,
                "phase": b["phase"],
                "lines": lines,
                "shots": shots,
                "live_cues": live_cues,
            }
        )
        if title_left_out:
            beats[-1]["title_left_out"] = f"{b['title']['said']}: {title_left_out}"
    check_sequence(requested_titles)
    require(
        any(s["sound"] != "mute" for b in beats for s in b["shots"]),
        "missing native ambience",
    )
    require(sequence == phases, "story order or missing phase")
    require(used >= 0.6 * pool and pool > 0, "less than 60% usable narration")
    for rule in story["required"]:
        require(
            any(
                b["id"] == rule["beat"]
                and any(
                    l["file"] == rule["file"]
                    and rule["phrase"].casefold() in l["text"].casefold()
                    for l in b["lines"]
                )
                for b in beats
            ),
            "missing required line",
        )
    tone = story.get("room_tone")
    if tone:
        r = files[tone["file"]]
        require(
            r["audio"]
            and 0 <= tone["in"]
            and tone["duration"] >= 1
            and tone["in"] + tone["duration"] <= r["duration"],
            "invalid room tone",
        )
    music = None
    require(type(story.get("instrumental", False)) is bool, "instrumental must be boolean")
    if story.get("instrumental"):
        path = out / "instrumental.wav"
        require(path.is_file() and not path.is_symlink(), "stage approved instrumental.wav outside raw")
        music = {"path": path.name, "sha256": digest(path)}
    accounting = check_words(story, transcripts, selected)
    plan = {
        "accounting": accounting,
        "narration_speed": default_rate,
        "instrumental": music,
        "room_tone": tone,
        "beats": beats,
        "frames": frame,
        "used": used,
        "pool": pool,
        "transcripts": stamps,
        "decisions": digest(decision_file or out / "story.json"),
        "cuts": story["cuts"],
    }
    timeline(plan)
    return plan


def checked(out):
    plan = read(out / "plan.json")
    require(
        compile_story(out, read(out / "story.json")) == plan, "plan drift, regenerate"
    )
    print(
        f"{len(plan['beats'])} beats, {plan['frames'] / FPS:.2f}s, {plan['used'] / plan['pool']:.1%} usable"
    )
    return plan
