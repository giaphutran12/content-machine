"""Conservative, measured dialogue pacing; never infer silence from text alone."""
import math
import subprocess

from sources import np, require

DEFAULT_SPEED = 1.25


def speed(value):
    require(type(value) in (int, float) and math.isfinite(value) and 1 <= value <= 1.5,
            "narration speed must be between 1 and 1.5")
    return float(value)


def quiet_gaps(db, words, limit=0.25, excluded=()):
    """Return source-time excisions strictly between words, in measured quiet.

    Keep 250 ms of an ordinary pause (400 ms after a sentence), including
    60 ms on both sides. A breath/noise may be intentional, so don't trim it.
    One contiguous quiet run per gap; no words or adjacent consonants are cut.
    """
    threshold = min(-32, max(-55, float(np.percentile(db, 10)) + 6))
    cuts = []
    for previous, following in zip(words, words[1:]):
        if any(a < following[0] and b > previous[1] for a, b in excluded):
            continue
        gap = following[0] - previous[1]
        hold = max(limit, 0.40) if previous[2].rstrip().endswith((".", "!", "?")) else limit
        if gap <= hold + 0.12:
            continue
        start = max(0, math.ceil((previous[1] + 0.06) * 100))
        stop = min(len(db), math.floor((following[0] - 0.06) * 100))
        low = db[start:stop] <= threshold
        boundaries = np.flatnonzero(np.diff(np.r_[False, low, False])).reshape(-1, 2)
        if not len(boundaries):
            continue
        a, b = max(boundaries, key=lambda pair: pair[1] - pair[0])
        # Keep a short quiet shoulder at each splice; leave the rest if uncertain.
        a, b = start + int(a) + 3, start + int(b) - 3
        frames = min(b - a, math.floor((gap - hold) * 100))
        if frames < 12:
            continue
        center = (a + b) // 2
        left = max(a, center - frames // 2)
        cuts.append([left / 100, (left + frames) / 100])
    return cuts


def elapsed(t, start, cuts, rate):
    """Map an absolute source time to shortened, pitch-preserving output time."""
    removed = sum(max(0, min(t, b) - max(start, a)) for a, b in cuts)
    return (t - start - removed) / rate



MAX_ORDINARY_PAUSE = 0.30


def approved_pauses(words, exceptions):
    """Review each deliberate hold by the index of its preceding retained word."""
    require(isinstance(exceptions, list), "pause_exceptions must be a list")
    approved = {}
    for item in exceptions:
        require(isinstance(item, dict), "invalid pause exception")
        i, reason = item.get("after_word"), item.get("reason")
        require(type(i) is int and 0 <= i < len(words) - 1 and i not in approved
                and isinstance(reason, str) and bool(reason.strip()),
                "invalid pause exception: cite the preceding retained word and reason")
        require(words[i + 1][0] > words[i][1], "pause exception has no source gap")
        approved[i] = reason.strip()
    return approved


def check_pauses(words, cuts, rate, approved):
    """Require every unresolved long inter-word gap to have a reviewed reason.

    Measure in output time using the exact cut map. Never infer an acoustic
    boundary or remove speech to pass this gate. A normal sentence boundary
    can retain up to 400 ms source time; anything longer needs a reason.
    """
    kept = []
    for i, (left, right) in enumerate(zip(words, words[1:])):
        a, b = left[1], right[0]
        if b <= a:
            continue
        duration = elapsed(b, a, cuts, rate)
        if duration <= MAX_ORDINARY_PAUSE + 1e-8:
            continue
        reason = approved.get(i)
        if not reason and left[2].rstrip().endswith((".", "!", "?")) and duration <= max(MAX_ORDINARY_PAUSE, .40 / rate) + 1e-8:
            reason = "normal sentence boundary"
        require(reason, f"unresolved narration gap {a:.3f}s–{b:.3f}s "
                f"({duration:.3f}s finished) after word {i} ({left[2]!r}); "
                "review measured audio or cite an intentional pause")
        kept.append(dict(after_word=i, source_start=a, source_end=b,
                         finished_seconds=round(duration, 6), reason=reason))
    return kept


def compress_audio(samples, start, cuts, rate, hz):
    """Remove only reviewed/measured sections, fade their edges, then use atempo."""
    pieces = []
    pos = 0
    for a, b in cuts:
        lo = max(0, round((a - start) * hz))
        hi = min(len(samples), round((b - start) * hz))
        require(pos <= lo < hi, "invalid measured gap")
        piece = samples[pos:lo].copy()
        fade = min(round(0.005 * hz), len(piece))
        if fade:
            piece[-fade:] *= np.linspace(1, 0, fade)
        if pos and len(piece):
            piece[:fade] *= np.linspace(0, 1, fade)
        pieces.append(piece)
        pos = hi
    tail = samples[pos:].copy()
    if pos:
        fade = min(round(0.005 * hz), len(tail))
        if fade:
            tail[:fade] *= np.linspace(0, 1, fade)
    pieces.append(tail)
    x = np.concatenate(pieces).astype("<f4")
    if rate == 1:
        return x
    # Extra silence after the already faded line gives atempo analysis enough
    # room to flush the last consonant. Only the resulting tail is cropped.
    x = np.pad(x, (0, round(0.2 * hz)))
    raw = subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-f", "f32le", "-ar", str(hz),
        "-ac", "1", "-i", "pipe:0", "-af", f"atempo={rate:.6f}",
        "-f", "f32le", "pipe:1",
    ], input=x.tobytes(), stdout=subprocess.PIPE, check=True).stdout
    return np.frombuffer(raw, "<f4").copy()


def _quiet_boundary(db, left, right):
    """Find a measured quiet splice between two reviewed word boundaries."""
    threshold = min(-32, max(-55, float(np.percentile(db, 10)) + 6))
    a, b = math.ceil(left * 100), min(len(db), math.floor(right * 100))
    if b - a < 4:
        raise ValueError("no measured quiet boundary around filler/repetition")
    low = db[a:b] <= threshold
    runs = np.flatnonzero(np.diff(np.r_[False, low, False])).reshape(-1, 2)
    require(len(runs) and max(y - x for x, y in runs) >= 4,
            "no measured quiet boundary around filler/repetition")
    x, y = max(runs, key=lambda pair: pair[1] - pair[0])
    return (a + (x + y) // 2) / 100


def removal_cuts(db, words, removed):
    """Cut explicit interior word ranges only when both joins have measured quiet."""
    result = []
    for item in removed:
        a, b = item["words"]
        left = _quiet_boundary(db, words[a - 1][1], words[a][0])
        right = _quiet_boundary(db, words[b - 1][1], words[b][0])
        require(left < right, "invalid measured speech removal")
        result.append([left, right])
    return result
