"""Display metadata for the 20 Tianchi defect classes (colour + plain-English description).

Names follow the upstream model (fdd.data.labels.CATEGORY_NAMES_EN); the descriptions are
our translations of the original Chinese Tianchi defect names, written for customers.
"""
from __future__ import annotations

from .engine import CATEGORY_NAMES_EN

COLORS = [
    "#FF4D6D", "#FFB020", "#00E5FF", "#8B5CF6", "#34D399", "#F472B6", "#A3E635",
    "#60A5FA", "#FB923C", "#E879F9", "#2DD4BF", "#FACC15", "#38BDF8", "#F87171",
    "#C084FC", "#4ADE80", "#FDBA74", "#93C5FD", "#FDA4AF", "#CBD5E1",
]

DESCRIPTIONS = [
    "A break through the fabric where yarns are cut or missing. Always a major defect.",
    "Water, oil or dirt marks picked up on the line or during handling.",
    "Stray extra filaments caught in the weave (Tianchi “three-silk”).",
    "A yarn knot or tied joint standing out from the surface.",
    "A pattern jump in jacquard or patterned weaving: part of the design is skipped.",
    "A run of short repeated weft floats that looks like a centipede (“hundred feet”).",
    "Small fibre balls or fuzz pills sitting on the surface.",
    "A thicker-than-normal warp (lengthwise) yarn forming a visible line.",
    "A slack warp yarn that leaves a wavy or puckered line.",
    "A broken or missing warp yarn: a gap line running along the fabric.",
    "An over-tensioned warp yarn pulling a tight line along the fabric.",
    "A thicker weft (crosswise) yarn making a visible bar across the width.",
    "Weft snarls or kinks that curl back into the fabric.",
    "Sizing or starch residue patches left from yarn preparation.",
    "Knots introduced at the warping stage, before weaving.",
    "Small scattered float skips that look like stars on the surface.",
    "A broken elastane (spandex) yarn in stretch fabric.",
    "Bands of thinner or denser weave, wavy bars or shade bars across the width.",
    "Rub, crush, repair or singeing marks from rollers and finishing.",
    "Other weaving faults: dead creases, cloudy weave, double picks or ends, reed marks.",
]

assert len(COLORS) == len(DESCRIPTIONS) == len(CATEGORY_NAMES_EN) == 20


def class_list() -> list[dict]:
    return [{"id": i + 1, "name": n, "color": COLORS[i], "description": DESCRIPTIONS[i]}
            for i, n in enumerate(CATEGORY_NAMES_EN)]


def color_rgb(category: int) -> tuple[int, int, int]:
    h = COLORS[category - 1].lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
