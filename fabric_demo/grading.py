"""Roll grading with the textile 4-point system -- business rules, kept out of the model.

Points per defect from its longest side (4-point system, as used with ASTM D5430):
  <= 3 in -> 1, <= 6 in -> 2, <= 9 in -> 3, > 9 in -> 4; holes: <= 1 in -> 2, > 1 in -> 4.
At most `max_points_per_yard` points are charged per linear yard of fabric.
points/100 yd^2 = points * 3600 / (width_in * length_yd).

Grade limits and the confidence a detection needs to count live in config/grading.json,
so a buyer's acceptance limits change without touching code or model.
"""
from __future__ import annotations

import json
from dataclasses import asdict, dataclass
from pathlib import Path

CONFIG = Path(__file__).resolve().parents[1] / "config" / "grading.json"
MM_PER_IN = 25.4
M_PER_YD = 0.9144
IN_PER_M = 1000 / MM_PER_IN
HOLE = 1  # category ID of "hole"


@dataclass(frozen=True)
class GradingRules:
    grade_a_max: float = 20.0          # points / 100 yd^2
    grade_b_max: float = 40.0          # above this the roll is rejected
    max_points_per_yard: int = 4
    min_score: float = 0.20            # detection confidence needed to count a defect
    min_grading_m: float = 3.0         # metres inspected before a provisional grade is shown
    alert_min_points: int = 4          # a defect worth this many points raises an operator alert

    @classmethod
    def load(cls, path: str | Path = CONFIG) -> "GradingRules":
        p = Path(path)
        return cls(**json.loads(p.read_text(encoding="utf-8"))) if p.exists() else cls()

    def as_dict(self) -> dict:
        return asdict(self)


def defect_points(length_mm: float, category: int) -> int:
    inches = round(length_mm / MM_PER_IN, 6)   # 76.2 mm is exactly 3 in, not 3.0000000000000004
    if category == HOLE:
        return 2 if inches <= 1 else 4
    if inches <= 3:
        return 1
    if inches <= 6:
        return 2
    return 3 if inches <= 9 else 4


def charged_points(defects: list[tuple[float, int]], rules: GradingRules) -> list[int]:
    """(metre along the roll, raw points) in roll order -> points charged after the per-yard cap."""
    used: dict[int, int] = {}
    out = []
    for metre, pts in defects:
        yard = int(metre / M_PER_YD)
        room = max(rules.max_points_per_yard - used.get(yard, 0), 0)
        charged = min(pts, room)
        used[yard] = used.get(yard, 0) + charged
        out.append(charged)
    return out


def points_per_100yd2(points: float, width_m: float, length_m: float) -> float:
    if width_m <= 0 or length_m <= 0:
        return 0.0
    return points * 3600 / (width_m * IN_PER_M * (length_m / M_PER_YD))


def grade(ppy: float, rules: GradingRules) -> str:
    if ppy <= rules.grade_a_max:
        return "A"
    return "B" if ppy <= rules.grade_b_max else "Reject"
