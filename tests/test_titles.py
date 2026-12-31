import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import titles
from sources import np
from test_story import Compiler
from titles import check_sequence, counted, place, unstable, wording


class Words(unittest.TestCase):
    def test_figures_come_from_the_spoken_words(self):
        for said, big, small in [
            ("two hundred kids", "200", "kids"),
            ("twenty-five rounds", "25", "rounds"),
            ("three thousand five hundred reps", "3,500", "reps"),
            ("$1,200.50 raised", "$1,200.50", "raised"),
            ("60% done.", "60%", "done"),
        ]:
            text = wording({"style": "number", "said": said})
            self.assertEqual((text["big"], text["small"]), (big, small))
        with self.assertRaisesRegex(ValueError, "start with the number"):
            wording({"style": "number", "said": "about ten kids"})

    def test_counter_keeps_its_format(self):
        fig = wording({"style": "number", "said": "1,200 reps"})["figure"]
        self.assertEqual(counted(fig, 0.9), "1,080")

    def test_bad_requests(self):
        for title in [
            {"style": "neon", "said": "home"},
            {"style": "behind", "said": "far too many words"},
            {"style": "step", "said": "turn"},
            {"style": "behind", "said": "home", "text": "invented"},
        ]:
            with self.assertRaises(ValueError):
                wording(title)

    def test_steps_count_up(self):
        check_sequence([{"style": "step", "n": 1}, {"style": "step", "n": 2}])
        with self.assertRaisesRegex(ValueError, "count"):
            check_sequence([{"style": "step", "n": 2}])


class Placement(unittest.TestCase):
    def setUp(self):
        fake = lambda size: titles.ImageFont.load_default(max(8, round(size)))
        mock = patch("titles.title_font", side_effect=fake)
        mock.start()
        self.addCleanup(mock.stop)
        self.title = {"style": "behind", "big": "home", "small": ""}

    def person(self, top, left=150, right=360):
        matte = np.zeros((640, 512), np.uint8)
        matte[top:, left:right] = 255
        return [matte] * 6

    def test_head_overlaps_the_word_and_every_letter_reads(self):
        spot, reason = place(self.title, self.person(190), 1080, 1350, 0.6)
        self.assertIsNone(reason)
        self.assertGreaterEqual(spot[-1], 0.04)
        self.assertLessEqual(spot[-1], 0.45)

    def test_no_person_or_no_room(self):
        self.assertFalse(titles.person_large_enough(self.person(640)))
        self.assertTrue(titles.person_large_enough(self.person(190)))
        _, reason = place(self.title, self.person(0, 0, 512), 1080, 1350, 0.6)
        self.assertIn("hides too much", reason)

    def test_jumping_cutout(self):
        left, right = self.person(0, 0, 200)[0], self.person(0, 300, 500)[0]
        self.assertTrue(unstable([left, right]))
        self.assertFalse(unstable([left, left]))

    def test_half_guessed_cutout_is_doubtful(self):
        self.assertFalse(titles.doubtful(self.person(190)))
        self.assertTrue(titles.doubtful([m // 2 for m in self.person(190)]))

    def test_white_background_is_refused_only_when_it_stays_unreadable(self):
        ink, nobody = np.ones((4, 4), np.float32), np.zeros((4, 4), np.float32)
        white = np.full((4, 4, 3), 255, np.uint8)
        dim = titles.background_dim(white, ink, nobody)
        self.assertGreater(dim, 0.2)
        self.assertEqual(titles.background_dim(white // 5, ink, nobody), 0.2)

    def test_missing_model_leaves_the_title_out(self):
        with tempfile.TemporaryDirectory() as d, patch.dict(
            "os.environ", {"MATTE_MODEL": d + "/none"}
        ):
            reason = titles.add_title(Path("x"), Path("y"), self.title, 0.6, 1080, 1350)
        self.assertIn("get-matte-model", reason)


class Schedule(unittest.TestCase):
    setUp = Compiler.setUp

    def test_title_starts_on_the_spoken_word(self):
        self.s["beats"][1]["breathe"] = 1
        self.s["beats"][1]["title"] = {"style": "behind", "said": "home"}
        beat = self.compile()["beats"][1]
        shot = beat["shots"][0]
        first_word = beat["lines"][0]["at"] + round((0.6 - 0.04) / 1.25 * 30)
        self.assertAlmostEqual(shot["at"] + shot["title"]["from"], first_word, delta=1)
        self.assertLessEqual(shot["title"]["from"] + shot["title"]["frames"], shot["frames"])

    def test_short_shot_leaves_it_out_and_unspoken_words_stop(self):
        self.s["beats"][1]["title"] = {"style": "behind", "said": "home"}
        beat = self.compile()["beats"][1]
        self.assertNotIn("title", beat["shots"][0])
        self.assertIn("shot ends", beat["title_left_out"])
        self.s["beats"][1]["title"]["said"] = "champion"
        with self.assertRaisesRegex(ValueError, "not spoken"):
            self.compile()

    def test_title_cannot_hide_inside_a_shot(self):
        self.s["beats"][1]["shots"][0]["title"] = {"big": "invented"}
        with self.assertRaisesRegex(ValueError, "on the beat"):
            self.compile()
