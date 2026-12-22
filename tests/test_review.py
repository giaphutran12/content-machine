"""The planner has to account for material it does not use."""

import unittest

from review import check_spoken, check_words
from story import timeline


class Review(unittest.TestCase):
    def setUp(self):
        self.transcripts = {
            "a": [[0, 0.2, "Hi"], [0.2, 0.5, "kids."], [0.65, 0.82, "Um."]]
        }
        self.take = {"file": "a", "words": [0, 2], "start": 0, "end": 0.55}
        self.story = {"discarded": [{"file": "a", "words": [2, 3], "reason": "filler"}]}

    def test_hidden_restart(self):
        for phrase in [
            "I'm exhausted. Let's do it again. I'm exhausted.",
            "Show the village here.",
            "Take two. Go.",
            "One more time.",
            "I'm sorry.",
        ]:
            words = [[i, i + 0.5, text] for i, text in enumerate(phrase.split())]
            with self.assertRaisesRegex(ValueError, "retake instruction"):
                check_spoken(words, 0, len(words))

    def test_hidden_filler(self):
        with self.assertRaisesRegex(ValueError, "audible filler"):
            check_spoken([[0, 0.2, "We"], [0.2, 0.4, "um"], [0.4, 0.7, "went."]], 0, 1)

    def test_real_question(self):
        self.assertEqual(
            check_spoken([[0.1, 0.9, "Would I do it again?"]], 0, 1),
            "Would I do it again?",
        )

    def test_fully_reviewed(self):
        tally = check_words(self.story, self.transcripts, [(self.take, False)])
        self.assertEqual(tally, {"kept": 2, "filler": 1})
        self.assertEqual(
            check_words(self.story, self.transcripts, [(self.take, True)]),
            {"omitted": 2, "filler": 1},
        )

    def test_reviewed_interior_removal_is_not_double_counted(self):
        transcript = {"a": [[0, .2, "We"], [.3, .5, "um"], [.65, .9, "went."]]}
        take = {"file": "a", "words": [0, 3], "start": 0, "end": 1,
                "remove_words": [{"words": [1, 2], "reason": "filler"}]}
        self.assertEqual(check_words({}, transcript, [(take, False)]), {"kept": 2, "filler": 1})
        with self.assertRaisesRegex(ValueError, "double-counted"):
            check_words({"discarded": [{"file": "a", "words": [1, 2], "reason": "filler"}]}, transcript, [(take, False)])

    def test_hole(self):
        with self.assertRaisesRegex(ValueError, "not fully reviewed"):
            check_words({}, self.transcripts, [(self.take, False)])

    def test_overlap(self):
        self.story["discarded"][0]["words"] = [1, 3]
        with self.assertRaisesRegex(ValueError, "double-counted"):
            check_words(self.story, self.transcripts, [(self.take, False)])

    def test_wrong_audio(self):
        self.take["start"] = 1
        with self.assertRaisesRegex(ValueError, "selected audio"):
            check_words(self.story, self.transcripts, [(self.take, False)])

    def test_captions_overlap_between_frames(self):
        b = {
            "shots": [],
            "lines": [{"cues": [[0, 0.501, "This."], [0.50, 0.8, "That."]]}],
        }
        with self.assertRaisesRegex(ValueError, "overlapping"):
            timeline({"frames": 30, "beats": [b]})
