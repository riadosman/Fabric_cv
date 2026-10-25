"""LoomSight demo web server: marketing site + live detection API (FastAPI).

Run:  .venv\\Scripts\\python.exe -m fabric_demo.server   (http://127.0.0.1:8090)

Routes: /api/health, /api/samples, /api/detect, /api/showcase, then static files:
/samples (sample catalogue), /media (videos), /docs (source notes), / (web/).
"""
from __future__ import annotations

import json
import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image, UnidentifiedImageError

from .classes import class_list
from .engine import ROOT, FabricDetector, load_rgb
from .grading import GradingRules

WEB = ROOT / "web"
MEDIA = WEB / "media"
CATALOG = ROOT / "data" / "samples" / "catalog"
DOCS = ROOT / "docs"
MAX_UPLOAD = 25 * 1024 * 1024

_detector: FabricDetector | None = None
_detector_lock = threading.Lock()


def detector() -> FabricDetector:
    global _detector
    with _detector_lock:
        if _detector is None:
            _detector = FabricDetector()
        return _detector


def _read_json(path: Path, default):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def _samples() -> list[dict]:
    return _read_json(CATALOG / "index.json", [])


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse({"error": message}, status_code=status)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    await run_in_threadpool(detector)  # load the model (and warm CUDA) before the first request
    yield


app = FastAPI(title="LoomSight demo", docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)


@app.middleware("http")
async def revalidate_site_code(request: Request, call_next):
    """HTML/CSS/JS/JSON always revalidate (ETag) so an update is never hidden by the cache; media stays cached."""
    response = await call_next(request)
    if not request.url.path.startswith(("/media/", "/samples/")):
        response.headers.setdefault("Cache-Control", "no-cache")
    return response


@app.get("/api/health")
def health():
    return {"brand_model": "YOLO11m tiled", "provider": detector().provider, "classes": class_list(),
            "min_score": GradingRules.load().min_score}


@app.get("/api/samples")
def samples():
    return _samples()


@app.get("/api/showcase")
def showcase():
    data = _read_json(MEDIA / "showcase" / "index.json", {"videos": []})
    if not data.get("hero_broll"):
        broll = sorted((MEDIA / "broll").glob("*.mp4")) if (MEDIA / "broll").is_dir() else []
        data["hero_broll"] = f"/media/broll/{broll[0].name}" if broll else None
    return data


@app.post("/api/detect")
async def detect(request: Request, sample: str | None = None):
    image_url = None
    if sample is not None:
        entry = next((s for s in _samples() if s.get("id") == sample), None)
        if entry is None:
            return _error(404, f"Unknown sample '{sample}'.")
        path = CATALOG / Path(entry["file"]).name  # catalogue file names only, no paths
        if not path.is_file():
            return _error(404, f"Sample file for '{sample}' is missing.")
        data = path.read_bytes()
        image_url = entry["url"]
    else:
        if not request.headers.get("content-type", "").startswith("image/"):
            return _error(415, "Send the image file as the request body with an image/* content type.")
        data = await request.body()
        if not data:
            return _error(400, "The request body is empty.")
        if len(data) > MAX_UPLOAD:
            return _error(413, "The image is larger than 25 MB.")
    try:
        img = await run_in_threadpool(load_rgb, data)
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        return _error(400, "The file could not be read as an image (use JPG or PNG).")
    pred = await run_in_threadpool(detector().predict, img)
    body = {
        "width": pred.width,
        "height": pred.height,
        "adapted": pred.adapted,
        "latency_ms": round(pred.latency_ms, 1),
        "provider": pred.provider,
        "detections": pred.detections(),
    }
    if image_url:
        body["image_url"] = image_url
    return body


for _d in (CATALOG, MEDIA, DOCS):
    _d.mkdir(parents=True, exist_ok=True)
app.mount("/samples", StaticFiles(directory=CATALOG), name="samples")
app.mount("/media", StaticFiles(directory=MEDIA), name="media")
app.mount("/docs", StaticFiles(directory=DOCS), name="docs")
app.mount("/", StaticFiles(directory=WEB, html=True), name="web")


def main() -> None:
    import uvicorn

    uvicorn.run(app, host=os.environ.get("FD_HOST", "127.0.0.1"), port=int(os.environ.get("FD_PORT", "8090")))


if __name__ == "__main__":
    main()
