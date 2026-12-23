import functools
import operator
import unittest

from story import levels, np, pick, silence


class Takes(unittest.TestCase):
    def test_restart(self):
        a = {"complete": True, "text": "I took the bus."}
        b = {"complete": True, "text": "We took the bus."}
        self.assertIs(pick([a, b, {"complete": False, "text": "We took"}]), b)

    def test_slates(self):
        for text in ["Let's do it again.", "Sorry, no.", "Um, so.", "I mean, no."]:
            with self.assertRaises(ValueError):
                pick([{"complete": True, "text": text}])


class Cutter(unittest.TestCase):
    def test_consonant_and_short_dip(self):
        samples = np.r_[
            np.full(16000, 0.1), np.zeros(480), np.full(2720, 0.07), np.zeros(16000)
        ]
        self.assertEqual(silence(levels(samples), 0.89) + 0.3, 1.5)

    def test_no_pause(self):
        with self.assertRaises(ValueError):
            silence(np.full(300, -12.0), 0.8)


class Coverage(unittest.TestCase):
    def test_early_transcript_is_not_a_cut_point(self):
        db = np.r_[np.full(190, -15.0), np.full(60, -48.0)]
        self.assertAlmostEqual(silence(db, 1.12), 1.9)

    def test_intentional_question_is_not_a_slate(self):
        line = {"complete": True, "text": "So would I do it again?"}
        self.assertIs(pick([line]), line)

    def test_rejected_last_restart(self):
        clean = {"complete": True, "text": "I slept it away."}
        self.assertIs(
            pick([clean, {"complete": True, "text": "Sorry, let's do it again."}]),
            clean,
        )

    def test_subtitle_boundaries(self):
        from story import phrases

        for length in range(3, 120):
            words = [str(i) for i in range(length)]
            groups = phrases(words)
            self.assertEqual(functools.reduce(operator.iadd, groups, []), words)
            self.assertTrue(all(3 <= len(g) <= 7 for g in groups))


class Compiler(unittest.TestCase):
    def setUp(self):
        from pathlib import Path
        from tempfile import TemporaryDirectory
        from unittest.mock import patch

        from sources import save
        from story import compile_story

        self.tmp = TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        out = Path(self.tmp.name)
        (out / "words").mkdir()
        files = {
            "n.wav": {"kind": "voice", "duration": 60, "sha256": "a", "audio": True},
            "field.mov": {
                "kind": "video",
                "duration": 45,
                "sha256": "b",
                "audio": False,
            },
            "sky.jpg": {"kind": "still", "duration": 0, "sha256": "c", "audio": False},
            "crowd.mov": {
                "kind": "video",
                "duration": 45,
                "sha256": "d",
                "audio": True,
            },
        }
        words = []
        beats = []
        for j, phase in enumerate(
            ["hook", "journey", "people", "peak", "reflection", "ending"]
        ):
            start = 3 * j
            words.extend(
                [
                    [start + 0.1, start + 0.3, "We"],
                    [start + 0.3, start + 0.6, "went"],
                    [start + 0.6, start + 0.9, "home."],
                ]
            )
            thought = {
                "takes": [
                    {
                        "file": "n.wav",
                        "complete": True,
                        "words": [start, start + 3],
                        "safe_until": start + 2,
                    }
                ]
            }
            shot = dict(
                file="crowd.mov",
                action=True,
                sound="ambience",
                view="wide",
                x=0.5,
                weight=1,
                **{"in": start},
            )
            beats.append(
                {"id": j, "phase": phase, "thoughts": [thought], "shots": [shot]}
            )
        save(out / "words/a.json", {"words": words})
        save(out / "words/d.json", {"words": []})
        self.s = {
            "sources": {n: r["sha256"] for n, r in files.items()},
            "beats": beats,
            "strongest": "crowd.mov",
            "required": [],
            "cuts": ["duplicate starts"],
        }
        save(out / "story.json", self.s)
        for name, result in [
            ("load_inventory", (out, files)),
            ("pcm", np.zeros(20 * 16000)),
        ]:
            mock = patch("story." + name, return_value=result)
            mock.start()
            self.addCleanup(mock.stop)
        self.compile = lambda: compile_story(out, self.s)

    def test_different_batch(self):
        plan = self.compile()
        self.assertEqual(plan["frames"], 168)
        self.assertEqual(plan["narration_speed"], 1.25)
        self.assertEqual(plan["used"], plan["pool"])
        self.assertEqual(plan["beats"][0]["lines"][0]["text"], "We went home.")

    def test_compiler_refuses_unresolved_gap_and_records_deliberate_exception(self):
        from pathlib import Path
        from unittest.mock import patch
        from sources import read, save
        path = Path(self.tmp.name) / "words" / "a.json"
        transcript = read(path)
        transcript["words"][:3] = [[.1, .2, "We"], [.7, .8, "went"], [.8, 1.0, "home."]]
        save(path, transcript)
        db = np.full(2000, -65.0)
        db[:100] = -12
        take = self.s["beats"][0]["thoughts"][0]["takes"][0]
        with patch("story.levels", return_value=db):
            with self.assertRaisesRegex(ValueError, "n.wav: unresolved narration gap"):
                self.compile()
            take["tighten_pauses"] = False
            with self.assertRaisesRegex(ValueError, "n.wav: unresolved narration gap"):
                self.compile()
            take["pause_exceptions"] = [{"after_word": 0, "reason": "intentional breath"}]
            line = self.compile()["beats"][0]["lines"][0]
            self.assertEqual(line["gap_cuts"], [])
            self.assertEqual(line["pause_review"][0]["finished_seconds"], .4)
            self.assertEqual(line["pause_review"][0]["reason"], "intentional breath")

    def test_narration_speed_override_does_not_change_source_coverage(self):
        default = self.compile()
        self.s["narration_speed"] = 1
        natural = self.compile()
        self.assertEqual(natural["frames"], 210)
        self.assertEqual(default["used"], natural["used"])
        self.s["beats"][0]["thoughts"][0]["takes"][0]["speed"] = 1.5
        faster = self.compile()
        self.assertLess(faster["frames"], natural["frames"])
        self.assertEqual(faster["beats"][0]["lines"][0]["speed"], 1.5)
        self.s["narration_speed"] = 2
        with self.assertRaisesRegex(ValueError, "speed"):
            self.compile()

    def test_unsafe(self):
        self.s["beats"][3]["shots"][0]["view"] = "head-down"
        with self.assertRaisesRegex(ValueError, "unsafe view"):
            self.compile()

    def test_wrong_order(self):
        self.s["beats"][1]["phase"] = "ending"
        with self.assertRaisesRegex(ValueError, "story order"):
            self.compile()

    def test_hook(self):
        self.s["beats"][0]["shots"][0]["action"] = False
        with self.assertRaisesRegex(ValueError, "hook"):
            self.compile()

    def test_required(self):
        self.s["required"] = [{"beat": 2, "file": "n.wav", "phrase": "unspoken"}]
        with self.assertRaisesRegex(ValueError, "required"):
            self.compile()

    def test_coverage(self):
        from sources import Path, read, save

        p = Path(self.tmp.name) / "words/a.json"
        words = read(p)["words"]
        for i in range(6, 12):
            w = [(x + i * 3, y + i * 3, t) for x, y, t in words[:3]]
            words.extend(w)
            self.s["beats"][0]["thoughts"].append(
                {
                    "omit": "alternate argument",
                    "takes": [
                        {
                            "file": "n.wav",
                            "complete": True,
                            "words": [i * 3, i * 3 + 3],
                            "safe_until": i * 3 + 2,
                        }
                    ],
                }
            )
        save(p, {"words": words})
        with self.assertRaisesRegex(ValueError, "60%"):
            self.compile()

    def test_still(self):
        b = self.s["beats"][2]
        b["breathe"] = 1.5
        b["shots"][0].update(file="sky.jpg", sound="mute", **{"in": 0})
        with self.assertRaisesRegex(ValueError, "still"):
            self.compile()

    def test_rushed_cut(self):
        self.s["beats"][2]["thoughts"][0]["takes"][0]["safe_until"] = 6.94
        with self.assertRaisesRegex(ValueError, "pause crosses"):
            self.compile()

    def test_tracking_and_caption_limits(self):
        shot = self.s["beats"][1]["shots"][0]
        for key, bad in [
            ("caption_y", 0.66),
            ("pan", [[0.8, 0.3], [0.1, 0.7]]),
            ("x_end", 1.1),
            ("zoom", 2.3),
        ]:
            shot[key] = bad
            with self.assertRaises(ValueError):
                self.compile()
            shot.pop(key)

    def test_live_actor_and_separate_captions(self):
        from story import timeline

        live = {
            "file": "crowd.mov",
            "in": 22,
            "x": 0.5,
            "view": "wide",
            "sound": "reaction",
            "duration": 1.5,
            "cues": [[0.1, 1.3, "Good catch!"]],
        }
        self.s["beats"][0]["live"] = [live]
        plan = self.compile()
        shots, _, cues = timeline(plan)
        self.assertEqual(plan["frames"], 213)
        self.assertEqual(shots[1]["frames"], 45)
        self.assertEqual(shots[1]["frames"], 45)
        self.assertEqual(cues[1][-1], "Good catch!")
        live["cues"] = []
        with self.assertRaisesRegex(ValueError, "caption live speech"):
            self.compile()

    def test_mute_cannot_substitute_for_native_sound(self):
        for b in self.s["beats"]:
            b["shots"][0]["sound"] = "mute"
        with self.assertRaisesRegex(ValueError, "native ambience"):
            self.compile()

    def test_required_on_source(self):
        self.s["required"] = [
            {"beat": 1, "file": "crowd.mov", "phrase": "We went home."}
        ]
        with self.assertRaisesRegex(ValueError, "missing required line"):
            self.compile()
