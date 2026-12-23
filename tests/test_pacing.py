"""Synthetic timing/PCM tests; no network, private files or paid services."""
import unittest

from pacing import approved_pauses, check_pauses, compress_audio, elapsed, quiet_gaps, removal_cuts
from render import music_envelope, RATE, STEP
from sources import np


class Pacing(unittest.TestCase):
    def test_measured_gap_only(self):
        words = [[0, .3, 'First'], [1.2, 1.5, 'word.'], [2.0, 2.3, 'Next']]
        db = np.full(250, -12.0)
        db[36:114] = -65
        db[156:194] = -65
        cuts = quiet_gaps(db, words)
        self.assertEqual(len(cuts), 1)
        a, b = cuts[0]
        self.assertGreater(a, .36)
        self.assertLess(b, 1.14)
        self.assertGreaterEqual(.9 - (b - a), .25 - 1e-8)
        self.assertAlmostEqual(elapsed(1.2, 0, cuts, 1.25), (1.2 - (b - a)) / 1.25)
        self.assertEqual(quiet_gaps(np.full(250, -10.0), words), [])

    def test_ordinary_quiet_gap_is_shortened_in_finished_time(self):
        words = [[0, .3, "We"], [.8, 1.0, "went."]]
        db = np.full(120, -12.0)
        db[30:80] = -65
        cuts = quiet_gaps(db, words)
        self.assertEqual(len(cuts), 1)
        self.assertLessEqual(elapsed(.8, .3, cuts, 1.25), .21)
        self.assertEqual(check_pauses(words, cuts, 1.25, {}), [])

    def test_noisy_or_untrimmed_gap_requires_review(self):
        words = [[0, .3, "We"], [.8, 1.0, "went."]]
        cuts = quiet_gaps(np.full(120, -12.0), words)
        self.assertEqual(cuts, [])
        with self.assertRaisesRegex(ValueError, "0.300s.*0.800s.*0.400s finished"):
            check_pauses(words, cuts, 1.25, {})
        # The planning switch cannot silently waive review.
        with self.assertRaisesRegex(ValueError, "unresolved narration gap"):
            check_pauses(words, [], 1.25, {})

    def test_reasoned_hold_is_protected_and_reported(self):
        words = [[0, .3, "We"], [.8, 1.0, "went."]]
        db = np.full(120, -65.0)
        approved = approved_pauses(words, [{"after_word": 0, "reason": "intentional breath"}])
        protected = [(words[i][1], words[i + 1][0]) for i in approved]
        cuts = quiet_gaps(db, words, excluded=protected)
        self.assertEqual(cuts, [])
        self.assertEqual(check_pauses(words, cuts, 1.25, approved), [{
            "after_word": 0, "source_start": .3, "source_end": .8,
            "finished_seconds": .4, "reason": "intentional breath"}])
        for bad in ([{"after_word": 0, "reason": " "}], [{"after_word": 1, "reason": "hold"}],
                    [{"after_word": 0, "reason": "hold"}, {"after_word": 0, "reason": "breath"}]):
            with self.assertRaisesRegex(ValueError, "invalid pause exception"):
                approved_pauses(words, bad)

    def test_sentence_pause_has_bounded_exception(self):
        words = [[0, .3, "Done."], [.7, 1.0, "Next."]]
        review = check_pauses(words, [], 1.25, {})
        self.assertEqual(review[0]["reason"], "normal sentence boundary")
        words[1][0] = .9
        with self.assertRaisesRegex(ValueError, "unresolved narration gap"):
            check_pauses(words, [], 1.25, {})

    def test_reviewed_interior_filler_uses_quiet_joins(self):
        words = [[.1, .25, "We"], [.4, .6, "um"], [.8, 1, "went."]]
        db = np.full(150, -65.0)
        for a, b, _ in words:
            db[round(100*a):round(100*b)] = -12
        cuts = removal_cuts(db, words, [{"words": [1, 2], "reason": "filler"}])
        self.assertEqual(len(cuts), 1)
        self.assertTrue(.25 < cuts[0][0] < .4)
        self.assertTrue(.6 < cuts[0][1] < .8)
        with self.assertRaisesRegex(ValueError, "quiet boundary"):
            removal_cuts(np.full(150, -10.0), words, [{"words": [1, 2], "reason": "filler"}])

    def test_pitch_preserved_and_duration_shortened(self):
        rate = 16000
        t = np.arange(rate * 2) / rate
        samples = (0.1 * np.sin(2 * np.pi * 440 * t)).astype('f4')
        paced = compress_audio(samples, 0, [], 1.25, rate)
        # Guard silence flushes atempo; analyze the middle, not the guard tail.
        self.assertGreater(len(paced), int(1.5 * rate))
        self.assertLess(len(paced), int(1.85 * rate))
        middle = paced[rate // 4:rate * 5 // 4]
        peak = np.argmax(np.abs(np.fft.rfft(middle)))
        self.assertLess(abs(peak - 440), 2)
        self.assertEqual(len(compress_audio(samples, 0, [[.6, 1.0]], 1.0, rate)), int(1.6 * rate))

    def test_music_quieter_under_speech_and_muted_for_live_moment(self):
        n = 4 * RATE
        voice = np.ones(n, np.float32)
        voice[RATE:2*RATE] = .25
        env = music_envelope(voice, [{"at": 90, "frames": 15, "live": True}], n)
        self.assertLess(env[RATE + 20], env[RATE - 20])
        self.assertTrue(np.all(env[90*STEP:105*STEP] == 0))
        self.assertEqual(len(env), n)
        self.assertLessEqual(float(env.max()), .301)
