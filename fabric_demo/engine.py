"""Tiled fabric-defect detector on ONNX Runtime -- no Ultralytics, no PyTorch.

Runs the upstream hazemaaa/fabric-defect-detection pipeline unchanged in spirit:
3 native-resolution strips + 1 global view, per-view NMS, seam-truncation drop
and weighted box fusion. Only the YOLO11m pre/post-processing that Ultralytics
used to do (letterbox, decode, NMS, box rescale) is re-implemented in NumPy so
the demo stays on the approved ONNX Runtime + NumPy + Pillow stack.

The fusion, tiling, label and seam code is imported from the unmodified vendor
copy in ``vendor/hf-fabric-defect-detection``.

`FD_ONNX_DEVICE` = `auto` (default: CUDA when available, else CPU), `cpu` or `cuda`.
"""
from __future__ import annotations

import io
import os
import sys
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
VENDOR = ROOT / "vendor" / "hf-fabric-defect-detection"
MODEL_PATH = VENDOR / "model.onnx"
if str(VENDOR) not in sys.path:
    sys.path.insert(0, str(VENDOR))

from fdd.data.labels import CATEGORY_NAMES_EN, IMAGE_HEIGHT, IMAGE_WIDTH, from_yolo_index  # noqa: E402
from fdd.data.tiling import GLOBAL_SIZE, tiles  # noqa: E402
from fdd.inference.fusion import weighted_box_fusion  # noqa: E402
from fdd.inference.predictor import (  # noqa: E402
    PredictorConfig,
    _to_full,
    drop_degenerate,
    drop_strip_truncated,
)

PAD_VALUE = 114          # Ultralytics letterbox grey
MAX_WH = 7680            # class offset for batched NMS, as in Ultralytics
MAX_NMS = 30000          # candidates kept before NMS, as in Ultralytics
Image.MAX_IMAGE_PIXELS = 60_000_000  # reject decompression bombs early

# Same settings as the upstream Streamlit app (app.py), CUDA instead of CPU.
DEFAULT_CONFIG = PredictorConfig(
    imgsz=1024, use_whole=False, use_strips=True, use_global=True,
    conf=0.05, iou=0.65, max_det=300, fuse_iou=0.55,
    conf_type="box_and_model", edge_policy="drop", tta_hflip=False,
)


def select_providers() -> list[str]:
    mode = os.environ.get("FD_ONNX_DEVICE", "auto").strip().lower()
    if mode not in ("auto", "cpu", "cuda"):
        raise ValueError("FD_ONNX_DEVICE must be auto, cpu or cuda")
    if mode == "cpu":
        return ["CPUExecutionProvider"]
    import onnxruntime as ort

    if "CUDAExecutionProvider" in ort.get_available_providers():
        try:
            ort.preload_dlls()  # pip-installed CUDA/cuDNN libraries
        except Exception:  # noqa: BLE001 - the session falls back to CPU if they stay missing
            pass
        return ["CUDAExecutionProvider", "CPUExecutionProvider"]
    if mode == "cuda":
        raise RuntimeError("FD_ONNX_DEVICE=cuda but the CUDA execution provider is not available")
    return ["CPUExecutionProvider"]


# -- image helpers -----------------------------------------------------------

def load_rgb(data: bytes | str | Path) -> np.ndarray:
    """Decode an image file (bytes or path) to an RGB uint8 array, EXIF-rotated."""
    src = io.BytesIO(data) if isinstance(data, (bytes, bytearray)) else data
    with Image.open(src) as im:
        im = ImageOps.exif_transpose(im)
        return np.asarray(im.convert("RGB"))


def resize_linear(img: np.ndarray, width: int, height: int) -> np.ndarray:
    """Bilinear resize with OpenCV INTER_LINEAR semantics (half-pixel centres, no antialias)."""
    h, w = img.shape[:2]
    if width >= w and height >= h:
        # Upscaling: Pillow's bilinear filter has the same kernel here and runs in C.
        return np.asarray(Image.fromarray(img).resize((width, height), Image.BILINEAR))

    def axis(n_out: int, n_in: int):
        x = (np.arange(n_out, dtype=np.float32) + 0.5) * (n_in / n_out) - 0.5
        x = np.clip(x, 0, n_in - 1)
        x0 = np.floor(x).astype(np.int64)
        return x0, np.minimum(x0 + 1, n_in - 1), x - x0

    # Downscaling (global view only): separable, rows first so the big gather is done once.
    y0, y1, fy = axis(height, h)
    f = img.astype(np.float32)
    rows = f[y0] * (1 - fy)[:, None, None] + f[y1] * fy[:, None, None]
    x0, x1, fx = axis(width, w)
    out = rows[:, x0] * (1 - fx)[None, :, None] + rows[:, x1] * fx[None, :, None]
    return np.clip(out + 0.5, 0, 255).astype(np.uint8)


_AREA_CACHE: dict[tuple[int, int], tuple[np.ndarray, np.ndarray]] = {}


def _area_weights(n_in: int, n_out: int) -> tuple[np.ndarray, np.ndarray]:
    """Per output pixel: the input pixels it covers and their coverage weights (OpenCV INTER_AREA)."""
    key = (n_in, n_out)
    if key not in _AREA_CACHE:
        s = n_in / n_out
        k = int(np.ceil(s)) + 1
        idx = np.zeros((n_out, k), np.int64)
        w = np.zeros((n_out, k), np.float32)
        for j in range(n_out):
            f1, f2 = j * s, min((j + 1) * s, n_in)
            cell = min(s, n_in - f1)
            for m, i in enumerate(range(int(np.floor(f1)), min(int(np.ceil(f2)), n_in))):
                idx[j, m] = i
                w[j, m] = (min(i + 1, f2) - max(i, f1)) / cell
        _AREA_CACHE[key] = (idx, w)
    return _AREA_CACHE[key]


def resize_area(img: np.ndarray, width: int, height: int) -> np.ndarray:
    """Downscale with OpenCV INTER_AREA semantics: each output pixel averages the area it covers."""
    h, w = img.shape[:2]
    yi, yw = _area_weights(h, height)
    xi, xw = _area_weights(w, width)
    f = img.astype(np.float32)
    rows = sum(f[yi[:, m]] * yw[:, m, None, None] for m in range(yi.shape[1]))
    out = sum(rows[:, xi[:, m]] * xw[None, :, m, None] for m in range(xi.shape[1]))
    return np.clip(np.rint(out), 0, 255).astype(np.uint8)


def letterbox(img: np.ndarray, size: int) -> tuple[np.ndarray, float, tuple[int, int]]:
    """Ultralytics LetterBox(auto=False, center=True): returns square image, gain, (left, top)."""
    h, w = img.shape[:2]
    r = min(size / h, size / w)
    nw, nh = int(round(w * r)), int(round(h * r))
    if (nw, nh) != (w, h):
        img = resize_linear(img, nw, nh)
    left = int(round((size - nw) / 2 - 0.1))
    top = int(round((size - nh) / 2 - 0.1))
    out = np.full((size, size, 3), PAD_VALUE, np.uint8)
    out[top:top + nh, left:left + nw] = img
    return out, r, (left, top)


def fit_to_frame(img: np.ndarray) -> tuple[np.ndarray, float, tuple[int, int]]:
    """Fit any photo inside the 2446x1000 loom frame (aspect kept, mean-colour padding)."""
    h, w = img.shape[:2]
    s = min(IMAGE_WIDTH / w, IMAGE_HEIGHT / h)
    nw, nh = max(1, int(round(w * s))), max(1, int(round(h * s)))
    resample = Image.BOX if s < 1 else Image.BILINEAR
    resized = np.asarray(Image.fromarray(img).resize((nw, nh), resample))
    frame = np.empty((IMAGE_HEIGHT, IMAGE_WIDTH, 3), np.uint8)
    frame[:] = img.reshape(-1, 3).mean(0).round().astype(np.uint8)
    ox, oy = (IMAGE_WIDTH - nw) // 2, (IMAGE_HEIGHT - nh) // 2
    frame[oy:oy + nh, ox:ox + nw] = resized
    return frame, s, (ox, oy)


# -- YOLO post-processing ----------------------------------------------------

def nms(boxes: np.ndarray, scores: np.ndarray, iou_thr: float, limit: int) -> np.ndarray:
    """Greedy NMS on score-sorted boxes; suppresses IoU > iou_thr (torchvision semantics)."""
    areas = np.clip(boxes[:, 2] - boxes[:, 0], 0, None) * np.clip(boxes[:, 3] - boxes[:, 1], 0, None)
    order = np.argsort(-scores, kind="stable")
    keep: list[int] = []
    while order.size and len(keep) < limit:
        i = order[0]
        keep.append(int(i))
        rest = order[1:]
        lt = np.maximum(boxes[i, :2], boxes[rest, :2])
        rb = np.minimum(boxes[i, 2:], boxes[rest, 2:])
        wh = np.clip(rb - lt, 0, None)
        inter = wh[:, 0] * wh[:, 1]
        iou = inter / np.maximum(areas[i] + areas[rest] - inter, 1e-9)
        order = rest[iou <= iou_thr]
    return np.asarray(keep, dtype=np.int64)


def decode(pred: np.ndarray, *, conf: float, iou: float, max_det: int):
    """One image's raw output (4 + nc, anchors) -> xyxy boxes, scores, 0-based classes."""
    p = pred.T
    cls_scores = p[:, 4:]
    cls = cls_scores.argmax(1)
    score = cls_scores[np.arange(len(p)), cls]
    m = score > conf
    p, cls, score = p[m], cls[m], score[m]
    if len(p) == 0:
        return np.zeros((0, 4)), np.zeros(0), np.zeros(0, int)
    if len(p) > MAX_NMS:
        top = np.argsort(-score, kind="stable")[:MAX_NMS]
        p, cls, score = p[top], cls[top], score[top]
    xy, half = p[:, :2], p[:, 2:4] / 2
    boxes = np.concatenate([xy - half, xy + half], axis=1)
    keep = nms(boxes + cls[:, None] * MAX_WH, score, iou, max_det)
    return boxes[keep], score[keep], cls[keep].astype(int)


class OrtYolo:
    """YOLO11 ONNX session with Ultralytics-equivalent pre/post-processing."""

    def __init__(self, model_path: str | Path = MODEL_PATH, providers: list[str] | None = None):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.log_severity_level = 3
        self.session = ort.InferenceSession(str(model_path), opts, providers=providers or select_providers())
        self.input_name = self.session.get_inputs()[0].name
        self.provider = self.session.get_providers()[0]
        self._lock = threading.Lock()

    def predict(self, crops: list[np.ndarray], *, imgsz: int, conf: float, iou: float,
                max_det: int, batch: int = 4):
        """RGB crops -> list of (boxes xyxy in crop pixels, scores, 0-based classes)."""
        out = []
        for start in range(0, len(crops), batch):
            chunk = crops[start:start + batch]
            boxed = [letterbox(c, imgsz) for c in chunk]
            x = np.stack([b[0] for b in boxed]).transpose(0, 3, 1, 2).astype(np.float32) / 255.0
            with self._lock:
                raw = self.session.run(None, {self.input_name: np.ascontiguousarray(x)})[0]
            for (crop, (_, gain, (left, top))), pred in zip(zip(chunk, boxed), raw):
                b, s, c = decode(pred, conf=conf, iou=iou, max_det=max_det)
                if len(b):
                    b = b.copy()
                    b[:, [0, 2]] = np.clip((b[:, [0, 2]] - left) / gain, 0, crop.shape[1])
                    b[:, [1, 3]] = np.clip((b[:, [1, 3]] - top) / gain, 0, crop.shape[0])
                out.append((b, s, c))
        return out


# -- full-image prediction ---------------------------------------------------

@dataclass
class Prediction:
    boxes: np.ndarray            # (N, 4) xyxy in the input image's pixels
    scores: np.ndarray           # (N,)
    categories: np.ndarray       # (N,) category IDs 1..20
    width: int
    height: int
    adapted: bool = False        # True when the photo was fitted into the 2446x1000 frame
    latency_ms: float = 0.0
    provider: str = ""
    extra: dict = field(default_factory=dict)

    def detections(self, min_score: float = 0.0) -> list[dict]:
        out = []
        for i in np.argsort(-self.scores, kind="stable"):
            if self.scores[i] < min_score:
                continue
            cat = int(self.categories[i])
            out.append({
                "id": len(out),
                "class_id": cat,
                "class_name": CATEGORY_NAMES_EN[cat - 1],
                "score": round(float(self.scores[i]), 4),
                "box": [round(float(v), 1) for v in self.boxes[i]],
            })
        return out


class FabricDetector:
    """The upstream TiledPredictor protocol on an `OrtYolo` session."""

    def __init__(self, model: OrtYolo | None = None, cfg: PredictorConfig | None = None):
        self.model = model or OrtYolo()
        self.cfg = cfg or DEFAULT_CONFIG

    @property
    def provider(self) -> str:
        return self.model.provider

    def _views(self, img: np.ndarray):
        cfg, views = self.cfg, []
        if cfg.use_strips:
            for t in tiles():
                views.append((f"s{t.index}", img[t.y0:t.y1, t.x0:t.x1], t))
        if cfg.use_global:
            # cv2.INTER_AREA in upstream. Pillow's BOX filter is NOT equivalent at this
            # non-integer scale (max pixel diff 40 measured), so resize_area reproduces it.
            g = resize_area(img, *GLOBAL_SIZE)
            views.append(("g", g, None))
        if not views:
            raise ValueError("no views enabled: set use_strips or use_global")
        return views

    def predict_frame(self, img: np.ndarray) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Upstream `TiledPredictor.predict_array` for one 2446x1000 RGB frame."""
        cfg = self.cfg
        if (img.shape[1], img.shape[0]) != (IMAGE_WIDTH, IMAGE_HEIGHT):
            raise ValueError(f"expected {IMAGE_WIDTH}x{IMAGE_HEIGHT}, got {img.shape[1]}x{img.shape[0]}")
        views = self._views(img)
        crops = [v[1] for v in views]
        if cfg.tta_hflip:
            crops = crops + [np.ascontiguousarray(c[:, ::-1]) for c in crops]
        results = self.model.predict(crops, imgsz=cfg.imgsz, conf=cfg.conf, iou=cfg.iou,
                                     max_det=cfg.max_det, batch=cfg.batch)

        all_b, all_s, all_l = [], [], []
        for i, (b, s, c) in enumerate(results):
            _, crop, tile = views[i % len(views)]
            if len(b) and i >= len(views):        # undo the hflip
                b = b.copy()
                b[:, [0, 2]] = crop.shape[1] - b[:, [2, 0]]
            fb = _to_full(b, tile)
            if cfg.edge_policy != "keep":
                fb, s, c = drop_strip_truncated(fb, s, c, tile, policy=cfg.edge_policy,
                                                tol=cfg.edge_tol, weight=cfg.edge_weight)
            all_b.append(fb)
            all_s.append(s)
            all_l.append(c)

        boxes = np.concatenate(all_b) if all_b else np.zeros((0, 4))
        scores = np.concatenate(all_s) if all_s else np.zeros(0)
        labels = np.concatenate(all_l) if all_l else np.zeros(0, int)
        boxes, scores, labels = drop_degenerate(boxes, scores, labels)
        n_passes = len(views) * (2 if cfg.tta_hflip else 1)
        boxes, scores, labels = weighted_box_fusion(boxes, scores, labels, iou_thr=cfg.fuse_iou,
                                                    n_views=n_passes, conf_type=cfg.conf_type)
        boxes, scores, labels = drop_degenerate(boxes, scores, labels)
        cats = np.array([from_yolo_index(int(c)) for c in labels], dtype=int)
        return boxes, scores, cats

    def predict(self, img: np.ndarray) -> Prediction:
        """Any RGB image: native 2446x1000 frames run as-is, other sizes are fitted first."""
        t0 = time.perf_counter()
        h, w = img.shape[:2]
        adapted = (w, h) != (IMAGE_WIDTH, IMAGE_HEIGHT)
        if adapted:
            frame, s, (ox, oy) = fit_to_frame(img)
            boxes, scores, cats = self.predict_frame(frame)
            if len(boxes):
                boxes = (boxes - np.array([ox, oy, ox, oy])) / s
                cx, cy = (boxes[:, 0] + boxes[:, 2]) / 2, (boxes[:, 1] + boxes[:, 3]) / 2
                inside = (cx >= 0) & (cx <= w) & (cy >= 0) & (cy <= h)   # drop boxes in the padding
                boxes, scores, cats = boxes[inside], scores[inside], cats[inside]
                boxes[:, [0, 2]] = np.clip(boxes[:, [0, 2]], 0, w)
                boxes[:, [1, 3]] = np.clip(boxes[:, [1, 3]], 0, h)
        else:
            boxes, scores, cats = self.predict_frame(img)
        return Prediction(boxes=boxes, scores=scores, categories=cats, width=w, height=h,
                          adapted=adapted, latency_ms=(time.perf_counter() - t0) * 1000,
                          provider=self.provider)
