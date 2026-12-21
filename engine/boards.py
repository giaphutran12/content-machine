"""Create private visual indexes for the planner, keeping raw material out of the release."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

from sources import digest, ff, read, require, save

CELL_W, CELL_H = 184, 148
SAMPLES = 8


def _video_samples(path, duration):
    # Output one row per video. Decode once with a bounded number of frames.
    raw = ff(
        "-threads",
        2,
        "-i",
        path,
        "-an",
        "-vf",
        f"fps={SAMPLES / duration:.12f}:eof_action=pass,"
        f"scale={CELL_W}:{CELL_H}:force_original_aspect_ratio=decrease,"
        f"pad={CELL_W}:{CELL_H}:(ow-iw)/2:(oh-ih)/2",
        "-frames:v",
        SAMPLES,
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
    )
    size = CELL_W * CELL_H * 3
    require(raw and len(raw) % size == 0, f"missing video thumbnails for {path.name}")
    return [
        Image.frombytes("RGB", (CELL_W, CELL_H), raw[i : i + size])
        for i in range(0, len(raw), size)
    ]


def build_boards(out, root):
    """Group sequential, stable inventory numbers by medium. No editorial choices."""
    packet = read(out / "framework.json")
    identities = {
        name: row["sha256"]
        for name, row in packet["sources"].items()
        if row["kind"] != "voice"
    }
    index = {
        "framework_sha256": digest(out / "framework.json"),
        "pictures": identities,
        "pages": {},
        "items": {},
    }
    folder = out / "boards"
    folder.mkdir(exist_ok=True)
    if (folder / "index.json").exists():
        old = read(folder / "index.json")
        if (
            old.get("pictures") == identities
            and all(
                Path(name).name == name
                and (folder / name).is_file()
                and digest(folder / name) == sha
                for name, sha in old["pages"].items()
            )
            and set(old["items"]) == set(identities)
            and all(item["page"] in old["pages"] for item in old["items"].values())
        ):
            old["framework_sha256"] = index["framework_sha256"]
            save(folder / "index.json", old)
            print(f"Verified {len(old['items'])} visual index entries", flush=True)
            return
    items = list(enumerate(sorted(packet["sources"].items()), 1))
    for kind, cols, rows in (("still", 6, 6), ("video", SAMPLES, 7)):
        entries = [(i, n, r) for i, (n, r) in items if r["kind"] == kind]
        count = cols * rows if kind == "still" else rows
        for start in range(0, len(entries), count):
            page = folder / f"{kind}-{1 + start // count:02}.jpg"
            grid = Image.new("RGB", (cols * CELL_W, rows * (CELL_H + 23)), "#151515")
            draw = ImageDraw.Draw(grid)
            for j, (i, name, r) in enumerate(entries[start : start + count]):
                path = root / name
                if kind == "still":
                    with Image.open(path) as src:
                        frame = ImageOps.exif_transpose(src).convert("RGB")
                        frame.thumbnail((CELL_W, CELL_H))
                        samples = [frame]
                    line, initial = divmod(j, cols)
                else:
                    line, initial = j, 0
                    samples = _video_samples(path, r["duration"])
                times = []
                for offset, pic in enumerate(samples):
                    x = (initial + offset) * CELL_W
                    y = line * (CELL_H + 23)
                    grid.paste(
                        pic,
                        (x + (CELL_W - pic.width) // 2, y + (CELL_H - pic.height) // 2),
                    )
                    label = f"{i:03}  {path.stem[-16:]}"
                    if kind == "video":
                        t = (offset + 0.5) * r["duration"] / SAMPLES
                        times.append(round(t, 2))
                        if offset:
                            label = f"{i:03}    ~{t:.1f}s"
                    draw.text((x + 4, y + CELL_H + 4), label, fill="#f8dc87")
                index["items"][name] = {
                    "number": i,
                    "page": page.name,
                    "row": line + 1,
                    "column": initial + 1,
                    "seconds": times,
                }
            grid.save(page, quality=91)
            index["pages"][page.name] = digest(page)
            print(
                f"Visual index {page.name} · {min(len(entries) - start, count)} sources",
                flush=True,
            )
    require(
        len(index["items"]) == packet["coverage"]["pictures"], "incomplete visual index"
    )
    save(folder / "index.json", index)
