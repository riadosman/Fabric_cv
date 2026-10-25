"""Measure the model on the local Tianchi samples: defect hit rate and false alarms on clean fabric.

    .venv\\Scripts\\python.exe -m scripts.evaluate_samples [--out data/samples/evaluation.json]

Caveat printed with the result: the samples come from the Tianchi Round-1 TRAIN split, which
the model was trained on (minus a held-out fold), so these numbers are optimistic.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fabric_demo.engine import FabricDetector, load_rgb  # noqa: E402
from fdd.inference.fusion import iou_matrix  # noqa: E402

SAMPLES = ROOT / "data" / "samples" / "tianchi"
THRESHOLDS = (0.10, 0.20, 0.30)


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", type=Path, default=ROOT / "data" / "samples" / "evaluation.json")
    args = ap.parse_args()
    ann = json.loads((SAMPLES / "annotations.json").read_text(encoding="utf-8"))
    gt: dict[str, list[dict]] = {}
    for r in ann:
        gt.setdefault(r["file"], []).append(r)
    files = sorted(p.name for p in SAMPLES.glob("*.jpg"))
    det = FabricDetector()
    preds, lat = {}, []
    for f in files:
        p = det.predict(load_rgb(SAMPLES / f))
        preds[f] = p
        lat.append(p.latency_ms)

    result = {"provider": det.provider, "images": len(files), "defect_images": sum(f in gt for f in files),
              "normal_images": sum(f not in gt for f in files), "gt_boxes": len(ann),
              "latency_ms_median": round(float(np.median(lat[1:] or lat)), 1), "by_threshold": {}}
    for thr in THRESHOLDS:
        hit30 = hit50 = img_flag = normal_flag = extra = 0
        per_class: dict[str, list[int]] = {}
        for f in files:
            p = preds[f]
            m = p.scores >= thr
            pb, pc = p.boxes[m], p.categories[m]
            rows = gt.get(f)
            if rows is None:
                normal_flag += int(m.any())
                continue
            img_flag += int(m.any())
            gb = np.array([r["bbox"] for r in rows], float)
            gc = np.array([r["category_id"] for r in rows])
            iou = iou_matrix(gb, pb) * (gc[:, None] == pc[None, :]) if len(pb) else np.zeros((len(gb), 0))
            best = iou.max(1) if iou.shape[1] else np.zeros(len(gb))
            hit30 += int((best >= 0.3).sum())
            hit50 += int((best >= 0.5).sum())
            extra += int(((iou.max(0) if len(gb) else np.zeros(len(pb))) < 0.3).sum()) if len(pb) else 0
            for r, b in zip(rows, best):
                per_class.setdefault(r["category_name_en"], [0, 0])
                per_class[r["category_name_en"]][0] += int(b >= 0.3)
                per_class[r["category_name_en"]][1] += 1
        result["by_threshold"][f"{thr:.2f}"] = {
            "gt_found_iou30": hit30, "gt_found_iou50": hit50,
            "defect_images_flagged": img_flag, "normal_images_flagged": normal_flag,
            "unmatched_predictions_on_defect_images": extra, "per_class_found_iou30": per_class}
    args.out.write_text(json.dumps(result, indent=1), encoding="utf-8")

    print(f"{result['images']} images ({result['defect_images']} defective, {result['normal_images']} clean), "
          f"{result['gt_boxes']} labelled defects, median {result['latency_ms_median']} ms/image on {det.provider}")
    for thr, r in result["by_threshold"].items():
        print(f"score >= {thr}: defects found {r['gt_found_iou30']}/{len(ann)} (IoU>=0.3), "
              f"{r['gt_found_iou50']}/{len(ann)} (IoU>=0.5); defective images flagged "
              f"{r['defect_images_flagged']}/{result['defect_images']}; clean images flagged "
              f"{r['normal_images_flagged']}/{result['normal_images']}; other boxes on defective images "
              f"{r['unmatched_predictions_on_defect_images']}")
    print("CAVEAT: samples are from the Tianchi TRAIN split the model was trained on -> optimistic numbers.")


if __name__ == "__main__":
    main()
