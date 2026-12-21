import sys
from pathlib import Path

from PIL import Image, ImageDraw

from sources import ff, require


def sheet(path, times, width=165, cols=6):
    height = round(width * (16 / 9 if "9x16" in path.name else 1.25))
    canvas = Image.new(
        "RGB", (cols * width, ((len(times) + cols - 1) // cols) * (height + 16))
    )
    draw = ImageDraw.Draw(canvas)
    numbers = sorted({round(t * 30) for t in times})
    terms = [f"eq(n\\,{n})" for n in numbers]
    while len(terms) > 1:
        terms = [
            "(" + "+".join(terms[i : i + 4]) + ")" for i in range(0, len(terms), 4)
        ]
    select = terms[0]
    frames = ff(
        "-i",
        path,
        "-an",
        "-vf",
        f"select={select},scale={width}:{height}",
        "-fps_mode",
        "passthrough",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
    )
    size = width * height * 3
    require(len(frames) == len(numbers) * size, "missing contact sheet frames")
    for i, t in enumerate(times):
        offset = numbers.index(round(t * 30)) * size
        pic = Image.frombytes("RGB", (width, height), frames[offset : offset + size])
        x = i % cols * width
        y = i // cols * (height + 16)
        canvas.paste(pic, (x, y))
        draw.text((x + 4, y + height), f"{t:.2f}")
    canvas.save(path.with_suffix(".jpg"), quality=93)


if __name__ == "__main__":
    sheet(Path(sys.argv[1]), list(range(20)), 180, 5)
