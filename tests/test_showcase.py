"""Showcase timeline maths: detection time, roll position, points and grade (no model, no FFmpeg)."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from PIL import Image

from fabric_demo.grading import GradingRules
from scripts.render_showcase import build_timeline, write_crops


class TimelineTest(unittest.TestCase):
    def setUp(self):
        self.rules = GradingRules(grade_a_max=20, grade_b_max=40, max_points_per_yard=4, min_score=0.2)
        # 0.7 mm/px at 42 m/min = 1000 web px per second
        self.kw = dict(n_frames=10, mm_per_px=0.7, speed=42.0, fps=30, rules=self.rules)

    def test_defect_time_and_position_follow_the_scroll(self):
        det = {"box": [100, 2400, 200, 2600], "score": 0.5, "class_id": 2}   # centre y = 2500 px
        tl = build_timeline([det], **self.kw)
        d = tl["defects"][0]
        self.assertAlmostEqual(d["t"], 2.5)
        self.assertAlmostEqual(d["metre"], 1.75)
        self.assertAlmostEqual(d["length_mm"], 140.0)
        self.assertEqual(d["points"], 2)                                    # 5.5 in
        self.assertAlmostEqual(tl["roll_length_m"], 7.0)
        self.assertAlmostEqual(tl["duration_s"], 11.0)                      # 10 s of web + 1 s tail

    def test_defects_are_sorted_and_capped_per_yard(self):
        big = [{"box": [0, y, 400, y + 400], "score": 0.9, "class_id": 2} for y in (500, 100)]  # 280 mm: 4 pt each
        tl = build_timeline(big, **self.kw)
        self.assertLess(tl["defects"][0]["t"], tl["defects"][1]["t"])
        self.assertEqual([d["points"] for d in tl["defects"]], [4, 0])      # same yard
        self.assertEqual(tl["summary"]["points"], 4)

    def test_new_timeline_fields(self):
        det = {"box": [100, 1400, 200, 1500], "score": 0.5, "class_id": 1, "frame": 1}
        tl = build_timeline([det], **self.kw)
        d = tl["defects"][0]
        self.assertEqual((tl["frames"], tl["frame_m"]), (10, 0.7))
        self.assertEqual((d["frame"], d["w_mm"], d["h_mm"]), (2, 70.0, 70.0))

    def test_crops_are_written_for_every_defect(self):
        with tempfile.TemporaryDirectory() as tmp:
            tmp = Path(tmp)
            frames = []
            for k in range(2):
                p = tmp / f"f{k}.jpg"
                Image.new("RGB", (2446, 1000), (90, 90, 90)).save(p)
                frames.append(p)
            dets = [{"box": [2400, 1950, 2446, 2000], "score": 0.5, "class_id": 2, "frame": 1},   # corner of frame 2
                    {"box": [10, 10, 2440, 990], "score": 0.5, "class_id": 18, "frame": 0}]       # whole frame 1
            tl = build_timeline(dets, **{**self.kw, "n_frames": 2})
            write_crops(frames, tl, tmp / "crops", "/media/showcase/x")
            for d in tl["defects"]:
                self.assertTrue(d["crop"].startswith("/media/showcase/x/d"))
                with Image.open(tmp / "crops" / Path(d["crop"]).name) as im:
                    self.assertEqual(im.size, (320, 200))

    def test_clean_roll_is_grade_a(self):
        tl = build_timeline([], **self.kw)
        self.assertEqual(tl["summary"], {"defects": 0, "points": 0, "points_per_100yd2": 0.0, "grade": "A"})


if __name__ == "__main__":
    unittest.main()
