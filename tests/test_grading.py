"""4-point grading rules (pure business logic)."""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from fabric_demo.grading import GradingRules, charged_points, defect_points, grade, points_per_100yd2


class GradingTest(unittest.TestCase):
    def test_points_by_length(self):
        self.assertEqual(defect_points(76.2, 2), 1)      # exactly 3 in
        self.assertEqual(defect_points(80, 2), 2)
        self.assertEqual(defect_points(200, 2), 3)
        self.assertEqual(defect_points(240, 2), 4)

    def test_holes(self):
        self.assertEqual(defect_points(20, 1), 2)
        self.assertEqual(defect_points(30, 1), 4)

    def test_cap_per_linear_yard(self):
        rules = GradingRules(max_points_per_yard=4)
        self.assertEqual(charged_points([(0.1, 3), (0.5, 3), (1.0, 3)], rules), [3, 1, 3])

    def test_points_per_100_square_yards(self):
        # 36 in wide, 100 yd long: points/100 yd2 == points
        self.assertAlmostEqual(points_per_100yd2(25, 36 * 0.0254, 100 * 0.9144), 25)

    def test_grade_limits_come_from_rules(self):
        rules = GradingRules(grade_a_max=10, grade_b_max=30)
        self.assertEqual([grade(x, rules) for x in (5, 10, 20, 31)], ["A", "A", "B", "Reject"])

    def test_load_from_json(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "g.json"
            p.write_text(json.dumps({"grade_a_max": 12, "grade_b_max": 34, "max_points_per_yard": 4, "min_score": 0.4}))
            self.assertEqual(GradingRules.load(p).grade_b_max, 34)
        self.assertEqual(GradingRules.load(Path(d) / "missing.json"), GradingRules())


if __name__ == "__main__":
    unittest.main()
