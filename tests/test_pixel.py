import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import pixel


def scene(**changes):
    return {
        "cast": [{"name": "Coach", "sheet": "coach", "at": -1}, {"name": "Me", "look": {"top": "#2f5d8a"}, "at": 1, "faces": "left"}],
        "steps": [{"do": "say", "who": "Coach", "text": "Trễ rồi đó con."}],
    } | changes


class Scene(unittest.TestCase):
    def check(self, **changes):
        return pixel.check_scene(scene(**changes), Path("."))

    def stops(self, why, **changes):
        with self.assertRaisesRegex(ValueError, why):
            self.check(**changes)

    def test_defaults_are_filled_in(self):
        done = self.check()
        self.assertEqual((done["place"], done["weather"], done["sign"]), ("gym", "rain", ""))
        self.assertEqual(done["steps"][0]["shot"], "talk")
        self.assertGreater(done["steps"][0]["seconds"], done["steps"][0]["typing"])
        self.assertNotEqual(done["cast"][0]["color"], done["cast"][1]["color"])

    def test_examples_pass(self):
        for example in sorted((pixel.HOME / "examples").glob("*.json")):
            pixel.check_scene(pixel.read(example), example.parent)

    def test_a_mistake_names_its_line(self):
        say = {"do": "say", "who": "Coach", "text": "Hi"}
        self.stops("step 2 who must be one of Coach, Me", steps=[say, say | {"who": "Ghost"}])
        self.stops("step 1 has unknown colour", steps=[say | {"colour": "red"}])
        self.stops("step 1 needs to", steps=[{"do": "walk", "who": "Me"}])
        self.stops("step 1 must do one of", steps=[{"do": "fly"}])
        self.stops("step 1 to must be a number", steps=[{"do": "walk", "who": "Me", "to": 90}])
        self.stops("the most is 90", steps=[say | {"text": "a" * 91}])
        self.stops("place must be one of", place="moon")
        self.stops("needs either a sheet or a look", cast=[{"name": "Me", "at": 0}])
        self.stops("look.top must look like", cast=[{"name": "Coach", "look": {"top": "blue"}, "at": 0}])
        self.stops("share a name", cast=[{"name": "Coach", "sheet": "coach", "at": 0}] * 2)

    def test_letters_the_font_lacks(self):
        self.stops("cannot draw 漢", steps=[{"do": "say", "who": "Coach", "text": "漢"}])

    def test_voices_are_all_or_none_and_set_the_timing(self):
        with tempfile.TemporaryDirectory() as folder:
            (Path(folder) / "a.wav").write_bytes(b"x")
            say = {"do": "say", "who": "Coach", "text": "Hi", "voice": "a.wav"}
            with patch.object(pixel, "seconds_of", return_value=2.0):
                done = pixel.check_scene(scene(steps=[say]), Path(folder))
                self.assertAlmostEqual(done["steps"][0]["seconds"], 2.45)
                with self.assertRaisesRegex(ValueError, "or none"):
                    pixel.check_scene(scene(steps=[say, {"do": "say", "who": "Me", "text": "No voice"}]), Path(folder))
        self.stops("no voice file", steps=[{"do": "say", "who": "Coach", "text": "Hi", "voice": "gone.wav"}])

    def test_every_sheet_can_play_every_move(self):
        for sheet in pixel.BUILT_IN:
            clips = json.loads((pixel.HOME / f"assets/sprites/{sheet}.json").read_text())["spritekiln"]["animations"]
            for move in (*pixel.MOVES, "idle", "talk", "walk", "run", "catch"):
                self.assertEqual(set(clips[move]["directions"]), {"e", "w"}, f"{sheet} {move}")


if __name__ == "__main__":
    unittest.main()
