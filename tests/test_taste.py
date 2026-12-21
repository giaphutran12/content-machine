"""Learn taste from finished videos without a model or a provider."""

import json
import subprocess
import tempfile
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

import taste


def video(path, seconds=4):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=s=320x568:r=30:d={seconds}",
         "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)],
        check=True,
    )


def rule(text, name="a.mp4", at=1.0):
    return {"rule": text, "seen": [{"video": name, "at": at}]}


GOOD = {"rules": [rule(f"Rule {i}.") for i in range(5)], "questions": ["Music or live sound?"]}


class Taste(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        base = Path(tmp.name)
        self.videos, self.out = base / "finished", base / "job"
        self.videos.mkdir()
        self.out.mkdir()
        video(self.videos / "a.mp4")

    def run_learn(self, answer):
        def fake_codex(cmd, **kw):
            if cmd[:3] == ["codex", "login", "status"]:
                return CompletedProcess(cmd, 0, "Logged in using ChatGPT", "")
            Path(cmd[cmd.index("--output-last-message") + 1]).write_text(json.dumps(answer))
            self.codex = cmd
            return CompletedProcess(cmd, 0)

        real = subprocess.run
        with patch("taste.spoken_words", return_value=[[0.2, 0.5, "hi"]]), patch(
            "subprocess.run", side_effect=lambda cmd, **kw: fake_codex(cmd, **kw) if cmd[0] == "codex" else real(cmd, **kw)
        ):
            return taste.learn(self.videos, self.out)

    def test_learns_rules_with_evidence(self):
        notes = self.run_learn(GOOD).read_text()
        self.assertIn("Rule 0. (seen in a.mp4 at 1s)", notes)
        self.assertIn("Music or live sound?", notes)
        self.assertIn("Default style underneath", notes)
        self.assertIn("--image", self.codex)
        facts = json.loads((self.out / "taste/facts.json").read_text())
        self.assertEqual(facts["a.mp4"]["width"], 320)
        self.assertTrue((self.out / "taste/a.jpg").is_file())

    def test_rejects_rule_without_evidence(self):
        bad = dict(GOOD, rules=GOOD["rules"][:4] + [{"rule": "Trust me.", "seen": []}])
        with self.assertRaisesRegex(ValueError, "cites where it was seen"):
            self.run_learn(bad)

    def test_rejects_unknown_video_and_time(self):
        with self.assertRaisesRegex(ValueError, "unknown video"):
            self.run_learn(dict(GOOD, rules=GOOD["rules"][:4] + [rule("X.", "b.mp4")]))

    def test_rejects_time_outside_video(self):
        with self.assertRaisesRegex(ValueError, "time outside"):
            self.run_learn(dict(GOOD, rules=GOOD["rules"][:4] + [rule("X.", at=99)]))

    def test_too_few_rules(self):
        with self.assertRaisesRegex(ValueError, "5 to 20 rules"):
            self.run_learn(dict(GOOD, rules=GOOD["rules"][:2]))

    def test_too_many_questions(self):
        with self.assertRaisesRegex(ValueError, "at most 5 questions"):
            self.run_learn(dict(GOOD, questions=["Why?"] * 6))

    def test_no_videos_points_to_default(self):
        (self.videos / "a.mp4").unlink()
        with self.assertRaisesRegex(ValueError, "default style"):
            taste.learn(self.videos, self.out)

    def test_default_style(self):
        notes = taste.use_default(self.out)
        self.assertIn("default style", notes.read_text())


if __name__ == "__main__":
    unittest.main()
