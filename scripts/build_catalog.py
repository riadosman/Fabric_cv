"""Build the "Try it" sample catalogue (data/samples/catalog/) from chosen sample images.

    .venv\\Scripts\\python.exe -m scripts.build_catalog img1.jpg img2.jpg ... [--annotations annotations.json]

Each image is copied as sNN.jpg with a 480 px thumbnail. The title comes from the image's
annotated Tianchi defects (most frequent class) when annotations are given, else "Fabric sample".
"""
from __future__ import annotations

import argparse
import json
import shutil
import sys
from collections import Counter
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fabric_demo.engine import CATEGORY_NAMES_EN  # noqa: E402
from fdd.data.labels import DEFECT_NAME_TO_LABEL  # noqa: E402

CATALOG = ROOT / "data" / "samples" / "catalog"


def title_for(rows: list[dict]) -> str:
    cats = []
    for r in rows:
        cat = r.get("category_id") or r.get("category_id_if_known") or DEFECT_NAME_TO_LABEL.get(r.get("defect_name_cn", ""))
        if cat:
            cats.append(int(cat))
    if not cats:
        return "Defect-free fabric" if rows == [] else "Fabric sample"
    name = CATEGORY_NAMES_EN[Counter(cats).most_common(1)[0][0] - 1].replace("-", " ")
    return name[0].upper() + name[1:] + (f" (+{len(cats) - 1} more)" if len(cats) > 1 else "")


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("images", nargs="+", type=Path)
    ap.add_argument("--annotations", type=Path)
    ap.add_argument("--normal", nargs="*", default=[], help="file names known to be defect-free")
    args = ap.parse_args()

    by_file: dict[str, list[dict]] = {}
    if args.annotations and args.annotations.exists():
        for r in json.loads(args.annotations.read_text(encoding="utf-8")):
            by_file.setdefault(Path(r["file"]).name, []).append(r)

    if CATALOG.exists():
        shutil.rmtree(CATALOG)
    (CATALOG / "thumbs").mkdir(parents=True)
    index = []
    for i, src in enumerate(args.images, 1):
        sid = f"s{i:02d}"
        with Image.open(src) as im:
            im = im.convert("RGB")
            im.save(CATALOG / f"{sid}.jpg", quality=92)
            thumb = im.copy()
            thumb.thumbnail((480, 480))
            thumb.save(CATALOG / "thumbs" / f"{sid}.jpg", quality=85)
            w, h = im.size
        rows = [] if src.name in args.normal else by_file.get(src.name)
        index.append({"id": sid, "title": title_for(rows) if rows is not None else "Fabric sample",
                      "url": f"/samples/{sid}.jpg", "thumb": f"/samples/thumbs/{sid}.jpg",
                      "width": w, "height": h, "file": f"{sid}.jpg", "source_file": src.name})
    (CATALOG / "index.json").write_text(json.dumps(index, indent=1), encoding="utf-8")
    print(f"catalogue: {len(index)} samples -> {CATALOG}")


if __name__ == "__main__":
    main()
