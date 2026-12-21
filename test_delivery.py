import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from delivery import unexpected
from package_check import export_package, linked_files, subtitles
from render import asset_key, run, track_position
from sources import save


class Delivery(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.path = self.folder / "subtitles.srt"

    def test_reject_invalid_caption(self):
        self.path.write_text(
            "1\n00:00:00,000 --> 00:00:00,800\nA trip inside the bus.\n"
        )
        self.assertEqual(subtitles(self.path, 30), 1)
        for extra in [
            "2\n00:00:00,700 --> 00:00:00,900\nOverlap.",
            "2\n00:00:00,850 --> 00:00:01,105\nBeyond.",
            "2\n00:00:00,850 --> 00:00:00,900\nOne two three four five six seven eight.",
        ]:
            self.path.write_text("1\n00:00:00,000 --> 00:00:00,800\nHi.\n\n" + extra)
            with self.assertRaises(ValueError):
                subtitles(self.path, 30)

    def test_no_rerouted_links(self):
        path = self.folder / "timeline.xml"
        for link in (
            "/raw/test.mp4",
            "media/../original.mov",
            "file:///raw/clip.mp4",
            "wrong/shot000.mp4",
        ):
            path.write_text(
                f'<xmeml version="5"><sequence><duration>30</duration><rate><timebase>30</timebase><ntsc>FALSE</ntsc></rate><media><video><track><clipitem><file><pathurl>{link}</pathurl></file></clipitem></track></video></media></sequence></xmeml>'
            )
            with self.assertRaisesRegex(ValueError, "media link"):
                linked_files(self.folder)

    def test_no_overwrite(self):
        with self.assertRaisesRegex(ValueError, "never overwrite"):
            export_package(self.folder, self.folder)

    def test_planned_freeze_only(self):
        events = [
            "freeze_start: 0.1",
            "freeze_start: 2.1",
            "black_start: 4",
            "silence_start: 5",
        ]
        photos = [{"kind": "still", "at": 60, "frames": 20}]
        self.assertEqual(
            unexpected(events, photos, 7), [events[0], events[2], events[3]]
        )

    def test_no_unreviewed_full_render(self):
        save(self.folder / "inventory.json", {"root": str(self.folder)})
        save(self.folder / "plan.json", {"frames": 607, "beats": []})
        with (
            patch("render.output_folder", return_value=self.folder / "version"),
            self.assertRaisesRegex(ValueError, "preview first"),
        ):
            run(self.folder, {"frames": 607, "beats": []}, "render")

    def test_crop_changes_invalidate_cache(self):
        shot = {"x": 0.2, "in": 0.4, "frames": 60, "kind": "video"}
        key = asset_key(shot, 540, 960, 60, "abc")
        for variant in (
            {"x": 0.4},
            {"x_end": 0.46},
            {"zoom": 1.1},
            {"pan": [[0.35, 0.43]]},
        ):
            self.assertNotEqual(
                key, asset_key({**shot, **variant}, 540, 960, 60, "abc")
            )
        self.assertNotEqual(key, asset_key(shot, 540, 960, 60, "def"))
        self.assertNotEqual(key, asset_key(shot, 540, 675, 60, "abc"))
        self.assertEqual(key, asset_key({**shot, "sound": "mute"}, 540, 960, 60, "abc"))
        self.assertIn("if(lt(n,", track_position({**shot, "pan": [[0.5, 0.7]]}))
