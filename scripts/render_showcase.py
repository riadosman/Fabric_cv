"""Render a simulated "live inspection line" video + roll-report timeline.

The given 2446x1000 frames are stacked into one continuous fabric web that scrolls up past
a scan beam at a chosen line speed. Every frame is detected at native resolution by the
real model (frame-aligned, so the model sees exactly the camera frames it was built for);
boxes appear when a defect crosses the beam and travel with the fabric. Grading uses the
4-point business rules in config/grading.json.

    .venv\\Scripts\\python.exe -m scripts.render_showcase --id line1 --title "..." img1.jpg img2.jpg ...

Writes web/media/showcase/<id>.mp4, <id>.jpg (poster), <id>.json (timeline) and updates
web/media/showcase/index.json. Requires FFmpeg on PATH.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from fabric_demo.classes import color_rgb  # noqa: E402
from fabric_demo.engine import CATEGORY_NAMES_EN, IMAGE_HEIGHT, IMAGE_WIDTH, FabricDetector, load_rgb  # noqa: E402
from fabric_demo.grading import GradingRules, charged_points, defect_points, grade, points_per_100yd2  # noqa: E402

OUT_DIR = ROOT / "web" / "media" / "showcase"
BG = np.array([6, 10, 18], np.float32)
CYAN = (0, 229, 255)
BEAM_FRAC = 0.58            # beam position, fraction of viewport height from the top
FLASH_S = 0.35


def font(size: int, bold: bool = True):
    for name in (("seguisb.ttf", "segoeuib.ttf", "arialbd.ttf") if bold else ("segoeui.ttf", "arial.ttf")):
        p = Path("C:/Windows/Fonts") / name
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default(size=size)


def detect_frames(paths: list[Path], rules: GradingRules) -> list[dict]:
    det = FabricDetector()
    out = []
    for k, p in enumerate(paths):
        img = load_rgb(p)
        if img.shape[:2] != (IMAGE_HEIGHT, IMAGE_WIDTH):
            raise SystemExit(f"{p}: expected {IMAGE_WIDTH}x{IMAGE_HEIGHT}, got {img.shape[1]}x{img.shape[0]}")
        pred = det.predict(img)
        keep = pred.scores >= rules.min_score
        for b, s, c in zip(pred.boxes[keep], pred.scores[keep], pred.categories[keep]):
            out.append({"box": [float(b[0]), float(b[1]) + k * IMAGE_HEIGHT, float(b[2]), float(b[3]) + k * IMAGE_HEIGHT],
                        "score": float(s), "class_id": int(c), "frame": k, "file": p.name})
        print(f"  frame {k + 1}/{len(paths)} {p.name}: {int(keep.sum())} defects ({pred.latency_ms:.0f} ms, {pred.provider})")
    return out


def build_timeline(dets: list[dict], *, n_frames: int, mm_per_px: float, speed: float, fps: int,
                   rules: GradingRules) -> dict:
    v = speed / 60 * 1000 / mm_per_px                       # web pixels per second
    web_h = n_frames * IMAGE_HEIGHT
    duration = web_h / v + 1.0
    width_m = IMAGE_WIDTH * mm_per_px / 1000
    roll_m = web_h * mm_per_px / 1000
    dets = sorted(dets, key=lambda d: (d["box"][1] + d["box"][3]) / 2)
    rows = []
    for d in dets:
        x1, y1, x2, y2 = d["box"]
        cy = (y1 + y2) / 2
        length_mm = max(x2 - x1, y2 - y1) * mm_per_px
        rows.append({"t": round(cy / v, 3), "metre": round(cy * mm_per_px / 1000, 3),
                     "class_id": d["class_id"], "class_name": CATEGORY_NAMES_EN[d["class_id"] - 1],
                     "score": round(d["score"], 3), "length_mm": round(length_mm, 1),
                     "raw_points": defect_points(length_mm, d["class_id"]),
                     "x_m": round((x1 + x2) / 2 * mm_per_px / 1000, 3), "frame": d.get("frame", 0) + 1,
                     "w_mm": round((x2 - x1) * mm_per_px, 1), "h_mm": round((y2 - y1) * mm_per_px, 1),
                     "box_web": [round(c, 1) for c in d["box"]]})
    for r, charged in zip(rows, charged_points([(r["metre"], r["raw_points"]) for r in rows], rules)):
        r["points"] = charged
    for i, r in enumerate(rows, 1):
        r["id"] = i
    total = sum(r["points"] for r in rows)
    ppy = points_per_100yd2(total, width_m, roll_m)
    return {"fps": fps, "duration_s": round(duration, 2), "speed_m_min": speed, "mm_per_px": mm_per_px,
            "width_m": round(width_m, 3), "roll_length_m": round(roll_m, 2),
            "frames": n_frames, "frame_m": round(IMAGE_HEIGHT * mm_per_px / 1000, 3),
            "rules": rules.as_dict(), "defects": rows,
            "summary": {"defects": len(rows), "points": total, "points_per_100yd2": round(ppy, 1),
                        "grade": grade(ppy, rules)}}


def write_crops(paths: list[Path], tl: dict, out_dir: Path, url_prefix: str, size=(320, 200)) -> None:
    """A native-resolution close-up of every defect (class-coloured outline) for the defect feed."""
    out_dir.mkdir(parents=True, exist_ok=True)
    aspect = size[0] / size[1]
    cache: dict[int, Image.Image] = {}
    for d in tl["defects"]:
        k = d["frame"] - 1
        if k not in cache:
            cache = {k: Image.open(paths[k]).convert("RGB")}
        im = cache[k]
        x1, y1, x2, y2 = d["box_web"]
        y1, y2 = y1 - k * IMAGE_HEIGHT, y2 - k * IMAGE_HEIGHT
        cx, cy = (x1 + x2) / 2, (y1 + y2) / 2
        w = max((x2 - x1) * 1.6, 160.0)
        h = max((y2 - y1) * 1.6, 100.0)
        w, h = max(w, h * aspect), max(h, w / aspect)
        w, h = min(w, IMAGE_WIDTH), min(h, IMAGE_HEIGHT)
        if w / h > aspect:          # the frame clipped the height: keep the aspect by narrowing
            w = h * aspect
        else:
            h = w / aspect
        left = min(max(cx - w / 2, 0), IMAGE_WIDTH - w)
        top = min(max(cy - h / 2, 0), IMAGE_HEIGHT - h)
        crop = im.crop((round(left), round(top), round(left + w), round(top + h))).resize(size, Image.LANCZOS)
        s = size[0] / w
        dr = ImageDraw.Draw(crop)
        dr.rectangle([(x1 - left) * s - 3, (y1 - top) * s - 3, (x2 - left) * s + 3, (y2 - top) * s + 3],
                     outline=color_rgb(d["class_id"]), width=3)
        name = f"d{d['id']:03d}.jpg"
        crop.save(out_dir / name, quality=86)
        d["crop"] = f"{url_prefix}/{name}"


class Renderer:
    def __init__(self, paths: list[Path], timeline: dict, out_w: int):
        self.k = out_w / IMAGE_WIDTH
        self.w = out_w
        self.h = int(round(IMAGE_HEIGHT * self.k / 2)) * 2      # even for yuv420p
        self.beam = int(self.h * BEAM_FRAC)
        self.frame_h = int(round(IMAGE_HEIGHT * self.k))
        self.n_frames = len(paths)
        self.paths = paths
        self.web_h = self.n_frames * self.frame_h
        self._cache: dict[int, np.ndarray] = {}   # only the 2-3 camera frames on screen stay in memory
        self.tl = timeline
        self.v = timeline["speed_m_min"] / 60 * 1000 / timeline["mm_per_px"] * self.k   # output px / s
        self.f_hud, self.f_hud_small, self.f_label = font(26), font(18, bold=False), font(17)
        self.beam_glow = np.exp(-((np.arange(self.h) - self.beam) / 10.0) ** 2)[:, None, None]

    def _frame(self, j: int) -> np.ndarray:
        if j not in self._cache:
            if len(self._cache) >= 3:
                self._cache.pop(min(self._cache))
            with Image.open(self.paths[j]) as im:
                self._cache[j] = np.asarray(im.convert("RGB").resize((self.w, self.frame_h), Image.LANCZOS))
        return self._cache[j]

    def frame(self, t: float) -> Image.Image:
        h, w, beam = self.h, self.w, self.beam
        top = -beam + self.v * t                       # web row (output scale) at viewport row 0
        canvas = np.empty((h, w, 3), np.float32)
        canvas[:] = BG
        r0, r1 = int(round(top)), int(round(top)) + h
        s0, s1 = max(r0, 0), min(r1, self.web_h)
        for j in range(s0 // self.frame_h, (s1 - 1) // self.frame_h + 1) if s1 > s0 else ():
            a, b = max(s0, j * self.frame_h), min(s1, (j + 1) * self.frame_h)
            canvas[a - r0:b - r0] = self._frame(j)[a - j * self.frame_h:b - j * self.frame_h]
        canvas[beam:] = canvas[beam:] * 0.55 + BG * 0.45   # fabric not yet inspected
        canvas += self.beam_glow * np.array(CYAN, np.float32) * 0.9
        frame = np.clip(canvas, 0, 255).astype(np.uint8)

        visible = []
        for d in self.tl["defects"]:
            if d["t"] > t:
                break
            x1, y1, x2, y2 = (c * self.k for c in d["box_web"])
            y1, y2 = y1 - top, y2 - top
            if y2 < -40 or y1 > h:
                continue
            visible.append((d, [x1, y1, x2, y2]))
            xa, ya, xb, yb = (int(max(v, 0)) for v in (x1, y1, min(x2, w - 1), min(y2, h - 1)))
            if xb > xa and yb > ya:                    # soft class-colour fill
                frame[ya:yb, xa:xb] = (frame[ya:yb, xa:xb] * 0.78 + np.array(color_rgb(d["class_id"])) * 0.22).astype(np.uint8)

        img = Image.fromarray(frame)
        dr = ImageDraw.Draw(img)
        for j in range(1, self.n_frames):                  # camera frame separators
            y = j * self.frame_h - top
            if 0 <= y < h:
                dr.line([(0, y), (w, y)], fill=(0, 120, 140), width=2)
                dr.text((w - 190, y + 6), f"CAM 1 · FRAME {j + 1:02d}", font=self.f_hud_small, fill=(90, 170, 190))
        for d, (x1, y1, x2, y2) in visible:
            col = color_rgb(d["class_id"])
            pad = 4
            x1, y1, x2, y2 = x1 - pad, y1 - pad, x2 + pad, y2 + pad
            dr.rectangle([x1, y1, x2, y2], outline=col, width=2)
            c = max(10, min(22, (x2 - x1) / 3, (y2 - y1) / 3))
            for (ax, ay, sx, sy) in ((x1, y1, 1, 1), (x2, y1, -1, 1), (x1, y2, 1, -1), (x2, y2, -1, -1)):
                dr.line([(ax, ay), (ax + sx * c, ay)], fill=col, width=5)
                dr.line([(ax, ay), (ax, ay + sy * c)], fill=col, width=5)
            age = t - d["t"]
            if age < FLASH_S:                           # detection flash: expanding white ring
                g = 6 + 30 * age / FLASH_S
                dr.rectangle([x1 - g, y1 - g, x2 + g, y2 + g], outline=(255, 255, 255), width=max(1, int(4 * (1 - age / FLASH_S))))
            text = f"{d['class_name'].replace('-', ' ').upper()}  {d['score'] * 100:.0f}%"
            tw = dr.textlength(text, font=self.f_label)
            ly = y1 - 28 if y1 - 28 > 4 else y2 + 6
            dr.rounded_rectangle([x1, ly, x1 + tw + 16, ly + 24], radius=6, fill=col)
            dr.text((x1 + 8, ly + 2), text, font=self.f_label, fill=(8, 12, 20))

        # HUD
        metres = max(0.0, self.v * t / self.k * self.tl["mm_per_px"] / 1000)
        metres = min(metres, self.tl["roll_length_m"])
        found = sum(1 for d in self.tl["defects"] if d["t"] <= t)
        dr.rounded_rectangle([18, 16, 470, 92], radius=12, fill=(8, 14, 26))
        dr.ellipse([34, 36, 48, 50], fill=(255, 64, 96) if int(t * 2) % 2 == 0 else (120, 30, 45))
        dr.text((58, 26), "LOOMSIGHT  LIVE INSPECTION", font=self.f_hud, fill=(235, 245, 255))
        dr.text((58, 60), f"{self.tl['speed_m_min']:.0f} m/min (simulated)   {metres:6.1f} m inspected",
                font=self.f_hud_small, fill=(150, 190, 215))
        badge = f"{found} DEFECTS"
        bw = dr.textlength(badge, font=self.f_hud)
        dr.rounded_rectangle([w - bw - 50, 16, w - 18, 72], radius=12, fill=(8, 14, 26))
        dr.text((w - bw - 34, 26), badge, font=self.f_hud, fill=(255, 176, 32) if found else (52, 211, 153))
        lw = dr.textlength("AI SCAN LINE", font=self.f_hud_small)
        dr.rounded_rectangle([18, beam - 50, 34 + lw, beam - 22], radius=8, fill=(8, 14, 26))
        dr.text((26, beam - 47), "AI SCAN LINE", font=self.f_hud_small, fill=CYAN)
        return img


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("images", nargs="+", type=Path)
    ap.add_argument("--id", required=True)
    ap.add_argument("--title", required=True)
    ap.add_argument("--description", default="")
    ap.add_argument("--speed", type=float, default=20.0, help="line speed, m/min (simulated)")
    ap.add_argument("--mm-per-px", type=float, default=0.7, help="assumed camera resolution")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--width", type=int, default=1920)
    ap.add_argument("--crf", type=int, default=24)
    args = ap.parse_args()
    if not shutil.which("ffmpeg"):
        raise SystemExit("FFmpeg is not on PATH")
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    rules = GradingRules.load()

    print(f"Detecting {len(args.images)} frames ...")
    dets = detect_frames(args.images, rules)
    tl = build_timeline(dets, n_frames=len(args.images), mm_per_px=args.mm_per_px, speed=args.speed,
                        fps=args.fps, rules=rules)
    tl.update({"id": args.id, "title": args.title, "description": args.description,
               "source_frames": [p.name for p in args.images]})
    write_crops(args.images, tl, OUT_DIR / args.id, f"/media/showcase/{args.id}")

    r = Renderer(args.images, tl, args.width)
    n = int(tl["duration_s"] * args.fps)
    mp4 = OUT_DIR / f"{args.id}.mp4"
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{r.w}x{r.h}",
           "-r", str(args.fps), "-i", "-", "-an", "-c:v", "libx264", "-preset", "slow", "-crf", str(args.crf),
           "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(mp4)]
    print(f"Rendering {n} frames at {r.w}x{r.h} ...")
    best_t, best_n = tl["duration_s"] / 2, -1
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as ff:
        for i in range(n):
            t = i / args.fps
            ff.stdin.write(r.frame(t).tobytes())
            on_screen = sum(1 for d in tl["defects"] if d["t"] <= t and t - d["t"] < r.h / r.v * 0.55)
            if on_screen > best_n:
                best_t, best_n = t, on_screen
        ff.stdin.close()
        if ff.wait() != 0:
            raise SystemExit("FFmpeg failed")
    r.frame(best_t).save(OUT_DIR / f"{args.id}.jpg", quality=88)
    (OUT_DIR / f"{args.id}.json").write_text(json.dumps(tl, indent=1), encoding="utf-8")

    index_path = OUT_DIR / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"videos": []}
    entry = {"id": args.id, "title": args.title, "src": f"/media/showcase/{args.id}.mp4",
             "poster": f"/media/showcase/{args.id}.jpg", "timeline": f"/media/showcase/{args.id}.json",
             "description": args.description, "duration_s": tl["duration_s"]}
    index["videos"] = [v for v in index.get("videos", []) if v["id"] != args.id] + [entry]
    index_path.write_text(json.dumps(index, indent=1), encoding="utf-8")
    s = tl["summary"]
    print(f"Done: {mp4.name} {mp4.stat().st_size / 1e6:.1f} MB, {tl['duration_s']} s, {s['defects']} defects, "
          f"{s['points_per_100yd2']} pts/100 yd2, grade {s['grade']}")


if __name__ == "__main__":
    main()
