## Project Background

LoomSight was developed as a one-day, AI-assisted prototyping project using Claude.

The objective was to explore how an existing computer vision model could be integrated into a practical fabric inspection workflow, combining model inference, image processing, business rules, and a web-based interface.

The project uses an existing open-source YOLO11m model. The model was not trained from scratch as part of this project.

## Data, Privacy & Licensing Notice

This project uses sample images from the public Alibaba Tianchi fabric-defect dataset.

Please note:

- The original dataset's redistribution and usage terms have not been independently verified.
- The licensing conditions of the model weights and their dependencies must be reviewed before redistribution or commercial deployment.
- Public availability of a dataset does not automatically grant unrestricted rights to reuse or republish its images.
- No claim is made that the sample data has undergone an independent privacy or data-protection audit.

This repository is intended as an experimental demonstration and learning project. Before using it in a public-facing or commercial environment, verify the applicable dataset, model, and dependency licenses, and replace sample assets where necessary.

## Development Approach

Claude was used as an AI-assisted development tool during implementation. The project demonstrates the integration and adaptation of existing AI capabilities into a software product prototype rather than original model training.





# LoomSight — fabric inspection demo

Experimental marketing + live demo for AI inspection of finished fabric at the winder.
It wraps the ready-made open model **hazemaaa/fabric-defect-detection** (YOLO11m, 20 Tianchi
cloth-flaw classes, tiled native-resolution inference) in a web page with:

- a simulated live inspection line video with a synced defect feed, roll map and 4-point grade,
- a "try it" area (sample images or your own upload) running the real model on the GPU,
- a defect library and how-it-works / pilot sections,
- a dedicated control-room page, `/live.html` (`?v=<video id>`), for the live line: 2D roll map,
  defect feed with close-up crops, class breakdown, points/100 yd² trend, major-defect alerts
  (`alert_min_points` in `config/grading.json`), playback speed and fullscreen. It defaults to the
  longest video, `shift-1` (152 s, 72 camera frames, 50.4 m, 1600×654, 60 MB).

"LoomSight" is a placeholder brand; check the trademark before any public use.

## Run

```powershell
.venv\Scripts\python.exe -m fabric_demo.server
# open http://127.0.0.1:8090
```

`FD_ONNX_DEVICE=auto|cpu|cuda` picks the ONNX Runtime provider (default `auto`, CPU fallback).
`FD_PORT` / `FD_HOST` change the address.

## Setup (already done on this PC)

```powershell
C:\Users\riyad\anaconda3\python.exe -m venv .venv
.venv\Scripts\python.exe -m pip install --require-hashes --only-binary=:all: -r requirements-gpu.lock.txt
.venv\Scripts\python.exe -m pip install -r requirements-web.txt
```

The model is in `vendor/hf-fabric-defect-detection/` (unmodified download, `model.onnx`
SHA-256 `d02abb575e9d053257f6d9839ce9ad0bc8de5d18e69623411a5aa7730e6f1ea5`, same as the
Hugging Face LFS record).

## How it is built

| Part | File | Notes |
|---|---|---|
| Detector | `fabric_demo/engine.py` | Upstream tiling / seam drop / weighted box fusion imported from `vendor/`; YOLO letterbox, decode and NMS re-implemented in NumPy so **no Ultralytics or PyTorch** is needed at runtime. |
| Business rules | `fabric_demo/grading.py`, `config/grading.json` | 4-point system, per-yard cap, points/100 yd², A / B / Reject limits, counting threshold. Not in the model. |
| Class texts / colours | `fabric_demo/classes.py` | Plain-English descriptions of the Tianchi classes. |
| Web server | `fabric_demo/server.py` | FastAPI: `/api/health`, `/api/samples`, `/api/detect`, `/api/showcase`, static `web/`. |
| Showcase videos | `scripts/render_showcase.py` | Stacks 2446×1000 frames into a moving web, runs the model per frame, writes MP4 (FFmpeg) + timeline JSON. |
| Sample catalogue | `scripts/build_catalog.py` | Copies curated samples to `data/samples/catalog/` with thumbnails. |
| Website | `web/` | Static HTML/CSS/JS, no external CDN. |

## Tests

```powershell
.venv\Scripts\python.exe -m unittest discover -s tests -t .
```

## Measured on this PC (2026-10-23, RTX 4050 Laptop, CUDA)

- **Port vs upstream**: on 14 samples the ONNX Runtime port and the original Ultralytics
  `TiledPredictor` gave the same boxes — CPU: 21/21 boxes matched at score ≥ 0.05, 4/4 at ≥ 0.30,
  mean score difference 0.0009 (GPU: 21/21 + one extra box just above 0.05). Getting there needed
  an exact OpenCV `INTER_AREA` re-implementation (`resize_area`); Pillow's BOX filter differed by up
  to 40 grey levels at this scale.
- **Latency**: ~0.45–0.6 s per 2446×1000 image (GPU inference ~0.11–0.16 s, the rest is the exact
  CPU resizing). The first request after start-up is ~1.4 s.
- **Detection on the 72 local samples** (`scripts/evaluate_samples.py`, 81 labelled defects,
  6 clean images): at score ≥ 0.20 → 22/81 defects found with the right class, 32/66 defective
  images flagged, 0/6 clean images flagged; at ≥ 0.10 → 34/81, 48/66, 1/6; at ≥ 0.30 → 17/81, 19/66,
  0/6. Holes, starch spots and abrasion marks are found well; faint stains score only 0.01–0.17.
  These samples come from the Tianchi TRAIN split (the model saw most of them), so real accuracy
  on new fabric will be lower.
- Demo counting threshold is therefore 0.20 (`config/grading.json` `min_score`, also the
  "Try it" default).

## Showcase videos

```powershell
.venv\Scripts\python.exe -m scripts.render_showcase --id roll-b --title "..." --speed 20 frame1.jpg frame2.jpg ...
```

Fast lines compress poorly: re-encode with `--crf 30` (roll-a went from 73 MB to 24 MB).
Each render also writes a 320×200 close-up per defect to `web/media/showcase/<id>/dNNN.jpg`
(`crop` in the timeline). Only the 2–3 camera frames on screen are kept in memory, so long rolls
render on a PC with ~2 GB free RAM. `shift-1` was rendered at CRF 28 and then scaled to 1600 px
wide at CRF 29 (120 MB → 60 MB).
The clean roll uses mirrored/flipped copies of the 6 defect-free frames to make a 19 m roll.
Videos show the "LOOMSIGHT" name in the HUD — re-render them if the brand changes.

## Limits (be honest in demos)

- The model was trained on the public Alibaba Tianchi Round-1 loom images (2446×1000). Other
  photos are fitted into that frame (`adapted: true`) and results are indicative only.
- Line speed and mm/pixel in the simulated videos are assumptions shown on screen, not measurements.
- Benchmark mAP@0.5 = 0.499 is the model authors' figure; it was not re-measured here.
- Licences: model weights are AGPL-3.0 (Ultralytics YOLO11, per the ONNX metadata); the Hugging
  Face repo is tagged MIT; Tianchi dataset terms are not stated. Demo/internal use only until
  these are cleared. See `docs/SOURCES.md` for every downloaded file.
- **Do not host this site publicly as is**: the sample images and showcase videos are Tianchi
  images with unknown terms. For a public page, replace them with your own fabric images.
- Sample selection favoured large, visible defects; the gallery and videos are curated.
