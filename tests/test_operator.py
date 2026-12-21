"""Exercise the worker contract without sending any material to a provider."""

import os
import tempfile
import unittest
from pathlib import Path
from subprocess import CompletedProcess
from unittest.mock import patch

import numpy as np

from cli import prepare_story
from framework import build_framework
from planner import check_login
from planner import main as plan
from runner import run_job
from sources import digest, read, save
from test_framework import batch


class Worker(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.job, self.raw = batch(Path(tmp.name).resolve(), voice="other.m4a")
        job = self.job
        self.args = [
            job / n
            for n in (
                "story.template.json",
                "inventory.json",
                "words",
                "story.candidate.json",
            )
        ]
        files = read(job / "inventory.json")["files"]
        lines = [
            "Watch that boat.",
            "Our boat left.",
            "We met Max.",
            "He jumped in.",
            "I miss home.",
            "We came back.",
        ]
        words = [
            [round(2 * j + 0.1 + 0.3 * k, 2), round(2 * j + 0.36 + 0.3 * k, 2), w]
            for j, line in enumerate(lines)
            for k, w in enumerate(line.split())
        ]
        source = job / "words" / (files["other.m4a"]["sha256"] + ".json")
        save(source, dict(read(source), words=words))
        self.template = build_framework(job, self.raw)
        boards = job / "boards"
        boards.mkdir()
        page = boards / "1.jpg"
        page.write_bytes(b"index")
        pictures = {k: v["sha256"] for k, v in files.items() if v["kind"] != "voice"}
        save(
            boards / "index.json",
            {
                "pictures": pictures,
                "pages": {"1.jpg": digest(page)},
                "items": {n: {"page": "1.jpg"} for n in pictures},
                "framework_sha256": self.template["framework"]["sha256"],
            },
        )
        beats = []
        for i, phase in enumerate(
            ["hook", "journey", "people", "peak", "reflection", "ending"]
        ):
            take = {
                "file": "other.m4a",
                "words": [i * 3, i * 3 + 3],
                "safe_until": 2 * i + 1.8,
                "complete": True,
            }
            shot = {
                "file": "day 1/ride.mov",
                "in": i * 3,
                "x": 0.5,
                "view": "wide",
                "weight": 1,
                "sound": "ambience",
                "action": True,
            }
            beats.append(
                {
                    "id": i,
                    "phase": phase,
                    "thoughts": [{"takes": [take]}],
                    "shots": [shot],
                }
            )
        self.reply = {
            "strongest": "day 1/ride.mov",
            "beats": beats,
            "discarded": [],
            "required": [],
            "cuts": ["All takes retained."],
        }

    def fake(self, cmd, **opts):
        if cmd[:3] == ["codex", "login", "status"]:
            return CompletedProcess(cmd, 0, "", "Logged in using ChatGPT\n")
        self.assertEqual(cmd[:2], ["codex", "exec"])
        self.assertIn("read-only", cmd)
        self.assertIn("--ephemeral", cmd)
        self.assertIn("framework.json", opts["input"])
        save(Path(cmd[cmd.index("--output-last-message") + 1]), self.reply)
        return CompletedProcess(cmd, 0)

    def test_reject_api_signin_before_planning(self):
        with patch(
            "planner.subprocess.run",
            return_value=CompletedProcess([], 0, "API key", ""),
        ) as run:
            with self.assertRaisesRegex(ValueError, "ChatGPT"):
                check_login()
            self.assertEqual(run.call_count, 1)

    def test_no_source_edits(self):
        self.reply["sources"] = {}
        with (
            patch("planner.subprocess.run", side_effect=self.fake),
            self.assertRaisesRegex(ValueError, "invalid planner"),
        ):
            plan(*self.args)
        self.assertFalse(self.args[3].exists())

    def test_changed_visual_index(self):
        (self.job / "boards/1.jpg").write_bytes(b"stale")
        with (
            patch("planner.subprocess.run") as call,
            self.assertRaisesRegex(ValueError, "page changed"),
        ):
            plan(*self.args)
        call.assert_not_called()

    def test_operator_does_not_improvise(self):
        with (
            patch.dict(os.environ, VLOG_PLANNER=""),
            self.assertRaisesRegex(ValueError, "planning required"),
        ):
            prepare_story(self.job, self.raw)
        self.assertFalse((self.job / "plan.json").exists())

    def test_new_trip_planner_adapter(self):
        with patch("planner.subprocess.run", side_effect=self.fake):
            plan(*self.args)
        proposal = read(self.args[-1])
        self.assertEqual(proposal["sources"], self.template["sources"])
        self.assertEqual(proposal["framework"], self.template["framework"])
        self.args[-1].rename(self.job / "story.json")
        with patch("story.pcm", return_value=np.zeros(14 * 16000)):
            result = prepare_story(self.job, self.raw)
        self.assertEqual(result["accounting"], {"kept": 18})
        self.assertEqual(result["beats"][1]["lines"][0]["text"], "Our boat left.")

    def test_rejected_candidate_cannot_become_the_story(self):
        def invalid(cmd, **options):
            reply = {**self.template, **self.reply}
            reply["beats"][0]["shots"][0]["view"] = "head-down"
            save(Path(cmd[-1]), reply)

        with (
            patch.dict(os.environ, VLOG_PLANNER="test-planner"),
            patch("cli.subprocess.run", side_effect=invalid),
            patch("story.pcm", return_value=np.zeros(14 * 16000)),
            self.assertRaisesRegex(ValueError, "unsafe view"),
        ):
            prepare_story(self.job, self.raw)
        self.assertFalse((self.job / "story.json").exists())
        self.assertFalse(self.args[-1].exists())
        self.assertTrue(list(self.job.glob("rejected-*.json")))

    def test_changed_notes_require_replanning(self):
        save(self.job / "story.json", self.template)
        (self.job / "EDITING-NOTES.md").write_text("Start on the ferry.")
        with self.assertRaisesRegex(ValueError, "stale framework"):
            prepare_story(self.job, self.raw)

    def test_runner_order(self):
        launched = []

        def fake(cmd, **kwargs):
            launched.append(cmd[1])
            return CompletedProcess(cmd, 0)

        with (
            patch("runner.subprocess.run", side_effect=fake),
            patch("render.output_folder", return_value=self.job / "proof"),
            patch.dict(os.environ),
        ):
            result = run_job(self.raw, 4, self.job)
        self.assertEqual(result.name, "Draft-proof")
        self.assertEqual(
            launched,
            [
                "inventory",
                "transcribe",
                "framework",
                "plan",
                "check",
                "preview",
                "render",
                "export",
                "verify",
            ],
        )

    def test_no_output_inside_raw(self):
        with self.assertRaisesRegex(ValueError, "separate"):
            run_job(self.raw, 4, self.raw / "output")
        self.assertFalse((self.raw / "output").exists())
