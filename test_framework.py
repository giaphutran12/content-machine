"""Fixture-only tests. No camera files, models or render processes are needed."""

import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from framework import build_framework, validate_framework
from sources import digest, read, save


def batch(base, voice="mic.m4a", text="We took the bus."):
    root, job = base / "raw", base / "job"
    (job / "words").mkdir(parents=True)
    rows = {}
    for name, kind, speech in [
        (voice, "voice", text),
        ("day 1/ride.mov", "video", "Where are we?"),
        ("park.jpg", "still", None),
        ("sunset.mov", "video", None),
    ]:
        path = root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes((name + (speech or "")).encode())
        sha = digest(path)
        rows[name] = {
            "kind": kind,
            "sha256": sha,
            "audio": speech is not None,
            "speech": bool(speech),
            "duration": 0 if kind == "still" else 30,
            "width": 0 if kind == "voice" else 1920,
            "height": 0 if kind == "voice" else 1080,
            "orientation": "audio" if kind == "voice" else "landscape",
        }
        if speech is not None:
            words = [[i / 4, (i + 1) / 4, w] for i, w in enumerate(speech.split())]
            save(
                job / "words" / f"{sha}.json",
                {"name": name, "model": "fixture", "words": words},
            )
    save(job / "inventory.json", {"root": str(root), "files": rows, "errors": []})
    return job, root


class FrameworkTests(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name)
        self.job, self.raw = batch(self.base)

    def transcript(self, name):
        sha = digest(self.raw / name)
        return self.job / "words" / f"{sha}.json"

    def test_preserves_reviewed_files_and_is_portable(self):
        for name in ("plan.json", "story.json"):
            (self.job / name).write_text("reviewed")
        template = build_framework(self.job, self.raw)
        original = (self.job / "framework.json").read_bytes()
        self.assertNotIn(str(self.base).encode(), original)
        self.assertIsNone(template["strongest"])
        self.assertEqual(template["beats"], [])
        self.assertEqual(template, build_framework(self.job, self.raw))
        for name in ("plan.json", "story.json"):
            self.assertEqual((self.job / name).read_text(), "reviewed")
        second, raw = batch(self.base / "moved")
        self.assertEqual(template, build_framework(second, raw))
        self.assertEqual((second / "framework.json").read_bytes(), original)

    def test_index_all_sources_no_autoapproval(self):
        template = build_framework(self.job, self.raw)
        packet = validate_framework(self.job, template)
        self.assertEqual(len(packet["sources"]), 4)
        self.assertEqual(packet["coverage"]["pictures"], 3)
        self.assertEqual(packet["coverage"]["transcripts"], 2)
        self.assertIsNone(packet["coverage"]["usable_seconds"])
        self.assertEqual(packet["coverage"]["indexed_words"], 4)
        self.assertIsNone(packet["planner"]["shot"]["view"])
        for name, row in packet["sources"].items():
            self.assertEqual(row["sha256"], digest(self.raw / name))
            if row["audio"]:
                ref = row["transcript"]
                self.assertEqual(digest(self.job / ref["path"]), ref["sha256"])
        self.assertEqual(len(packet["voice_candidates"]), 1)
        self.assertEqual(packet["voice_candidates"][0]["file"], "mic.m4a")

    def test_new_trip_slate_and_question_stay_separate(self):
        text = (
            "We took a train to "
            "let’s do it again We took a train to Huế. "
            "Show the church here. So would I do it again?"
        )
        job, raw = batch(self.base / "Huế", "narration/ride.wav", text)
        template = build_framework(job, raw)
        packet = validate_framework(job, template)
        parts = packet["voice_candidates"]
        self.assertEqual(len(parts), 5)
        self.assertEqual(parts[1]["flags"], ["restart"])
        self.assertEqual(parts[2]["similar_opening"], ["narration/ride.wav", 0, 5])
        self.assertIn("possible_retake", parts[2]["flags"])
        self.assertIn("possible_edit_note", parts[3]["flags"])
        self.assertEqual(parts[-1]["flags"], [])
        self.assertNotIn("mic.m4a", template["sources"])
        self.assertEqual(
            [i for c in parts for i in range(*c["words"])],
            list(range(len(text.split()))),
        )
        for part in parts:
            self.assertIsNone(part["complete"])
            self.assertIsNone(part["safe_until"])
            self.assertIsNone(part["disposition"])

    def test_timestamp_gaps_multiword_tokens_and_short_repeats(self):
        path = self.transcript("mic.m4a")
        doc = read(path)
        doc["words"] = [[0.1, 0.5, "I, I"], [1.3, 1.4, "Sorry"], [1.5, 1.6, "Um."]]
        save(path, doc)
        build_framework(self.job, self.raw)
        a, b, c = validate_framework(self.job)["voice_candidates"]
        self.assertIn("repeated_words", a["flags"])
        self.assertEqual(a["next_word_start"], 1.3)
        self.assertEqual(b["words"], [1, 2])
        self.assertIn("possible_filler", c["flags"])

    def test_wrong_batch_and_changed_media(self):
        with self.assertRaisesRegex(ValueError, "wrong raw folder"):
            build_framework(self.job, self.base)
        (self.raw / "park.jpg").write_bytes(b"changed")
        with self.assertRaisesRegex(ValueError, "source set changed"):
            build_framework(self.job, self.raw)
        self.assertFalse((self.job / "story.template.json").exists())

    def test_missing_camera_transcript_blocks_packet(self):
        self.transcript("day 1/ride.mov").unlink()
        with self.assertRaisesRegex(ValueError, "missing transcript"):
            build_framework(self.job, self.raw)

    def test_misfiled_and_malformed_voice_transcript(self):
        path = self.transcript("mic.m4a")
        doc = read(path)
        save(path, {**doc, "name": "day 1/ride.mov"})
        with self.assertRaisesRegex(ValueError, "another source"):
            build_framework(self.job, self.raw)
        for words in (
            [],
            [[1, 2, "a"], [0, 1, "b"]],
            [[2, 1, "c"]],
            [[False, 1, "a"]],
            [[1, 2, ""]],
        ):
            with self.subTest(words=words):
                save(path, {**doc, "words": words})
                with self.assertRaisesRegex(
                    ValueError, "invalid word|no transcribed voiceover"
                ):
                    build_framework(self.job, self.raw)

    def test_transcript_change_invalidates_packet_and_old_decisions(self):
        old = build_framework(self.job, self.raw)
        path = self.transcript("day 1/ride.mov")
        save(path, {**read(path), "words": []})
        with self.assertRaisesRegex(ValueError, "stale framework"):
            validate_framework(self.job, old)
        new = build_framework(self.job, self.raw)
        with self.assertRaisesRegex(ValueError, "wrong story framework"):
            validate_framework(self.job, old)
        packet = validate_framework(self.job, new)
        self.assertTrue(
            packet["sources"]["day 1/ride.mov"]["transcript"]["review_speech"]
        )

    def test_template_edits_block_handoff(self):
        template = build_framework(self.job, self.raw)
        template["strongest"] = "sunset.mov"
        save(self.job / "story.template.json", template)
        with self.assertRaisesRegex(ValueError, "stale story template"):
            validate_framework(self.job)
