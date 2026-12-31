import subprocess
import tempfile
import unittest
from pathlib import Path

import design


def line(text="Hello there", x=200, y=400, r=800, b=460, **changes):
    box = {"x": x, "y": y, "r": r, "b": b}
    return {"text": text, **box, "lines": [box], "size": 60, "font": "Be Vietnam Pro", "packed": True, "cut": False} | changes


class Page:
    """Stands in for the browser: says which words can be seen at each look."""

    def __init__(self, looks):
        self.looks = iter(looks)

    def words(self):
        return [dict(w) for w in next(self.looks)]

    def contrast(self, words):
        return [9.0] * len(words)


class Words(unittest.TestCase):
    def faults(self, *words, contrast=9.0, shape="9x16", film=True):
        return " | ".join(design.faults(words, [contrast] * len(words), shape, film))

    def test_good_words_pass(self):
        self.assertEqual(self.faults(line()), "")

    def test_each_fault_is_named(self):
        self.assertIn("runs off the frame", self.faults(line(r=1200)))
        self.assertIn("cut off by its box", self.faults(line(cut=True)))
        self.assertIn("too small to read on a phone: 18 px, at least 24", self.faults(line(size=18)))
        self.assertIn("uses the font Papyrus", self.faults(line(packed=False, font="Papyrus")))
        self.assertIn("too pale against its background: contrast 2.0", self.faults(line(), contrast=2.0))
        self.assertIn("lie on top of each other", self.faults(line("One"), line("Two", y=410, b=470)))

    def test_the_bottom_third_is_closed_in_a_tall_film_but_open_in_a_picture(self):
        low = line(y=1500, b=1560)
        self.assertIn("leaves the safe area", self.faults(low))
        self.assertEqual(self.faults(low, film=False), "")

    def test_lines_that_only_share_a_block_do_not_overlap(self):
        title = line("go outside", x=64, y=60, r=850, b=500)
        title["lines"] = [{"x": 64, "y": 60, "r": 330, "b": 250}, {"x": 64, "y": 290, "r": 850, "b": 500}]
        self.assertEqual(self.faults(title, line("Sundays", x=700, y=96, r=1000, b=140), shape="4x5", film=False), "")


class Reading(unittest.TestCase):
    def read(self, looks):
        reading, page = design.Reading("9x16"), Page(looks)
        for i in range(len(looks)):
            reading.look(page, i * design.LOOK_EVERY)
        return " | ".join(reading.verdict())

    def test_a_line_needs_time(self):
        long = line("one two three four five six seven eight")
        self.assertIn("can be read for only 0.5 s; it needs 1.8", self.read([[long]] * 2 + [[]] * 6))
        self.assertEqual(self.read([[long]] * 8), "")

    def test_a_number_that_counts_is_one_line(self):
        self.assertEqual(self.read([[line(f"{n} people in 19{n}")] for n in range(50, 60)]), "")

    def test_a_line_that_is_typed_out_is_judged_when_complete(self):
        self.assertEqual(self.read([[line("He")], [line("Hello")]] + [[line("Hello there")]] * 4), "")

    def test_words_on_the_move_are_not_measured(self):
        self.assertEqual(self.read([[line(y=1800 - 300 * i, b=1860 - 300 * i)] for i in range(5)] + [[line(y=300, b=360)]] * 3), "")


class Pages(unittest.TestCase):
    def test_starters_are_found_by_name_and_copied_once(self):
        self.assertEqual(design.find(Path("poster")).parent.name, "poster")
        with self.assertRaisesRegex(ValueError, "Starters: app, carousel, chart"):
            design.find(Path("no-such-thing"))
        with tempfile.TemporaryDirectory() as folder:
            mine = Path(folder) / "mine"
            design.copy_starter("poster", mine)
            self.assertTrue((mine / "index.html").is_file())
            with self.assertRaisesRegex(ValueError, "already exists"):
                design.copy_starter("poster", mine)

    def test_commands_refuse_what_does_not_fit(self):
        tool = [str(Path(__file__).parents[1] / "vlog-cut")]
        for wrong, why in [(["design", "poster"], "require --to"), (["check", "plan.json", "--draft"], "only apply to pixel and design"), (["pixel", "a.json", "--to", "x", "--over", "b.mp4"], "--over only applies to design")]:
            done = subprocess.run(tool + wrong, capture_output=True, text=True)
            self.assertNotEqual(done.returncode, 0)
            self.assertIn(why, done.stderr)


if __name__ == "__main__":
    unittest.main()
