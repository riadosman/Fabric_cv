"""HTTP API end to end: real uvicorn server on a free local port, real model."""
from __future__ import annotations

import io
import json
import socket
import threading
import time
import unittest
import urllib.error
import urllib.request

from PIL import Image

from fabric_demo import engine


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@unittest.skipUnless(engine.MODEL_PATH.exists(), "model.onnx not downloaded")
class ServerTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import uvicorn

        from fabric_demo.server import app

        cls.port = _free_port()
        cls.server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=cls.port, log_level="warning"))
        cls.thread = threading.Thread(target=cls.server.run, daemon=True)
        cls.thread.start()
        deadline = time.time() + 120
        while not cls.server.started and time.time() < deadline:
            time.sleep(0.2)
        if not cls.server.started:
            raise RuntimeError("server did not start")

    @classmethod
    def tearDownClass(cls):
        cls.server.should_exit = True
        cls.thread.join(timeout=10)

    def call(self, path, data=None, ctype=None):
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}{path}", data=data,
                                     method="POST" if data is not None or path.startswith("/api/detect") else "GET")
        if ctype:
            req.add_header("Content-Type", ctype)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, r.read()
        except urllib.error.HTTPError as e:
            return e.code, e.read()

    def test_health_lists_twenty_classes(self):
        status, body = self.call("/api/health")
        self.assertEqual(status, 200)
        data = json.loads(body)
        self.assertEqual(len(data["classes"]), 20)
        self.assertEqual(data["classes"][1]["name"], "stain")

    def test_detect_upload(self):
        buf = io.BytesIO()
        Image.new("RGB", (640, 480), (150, 140, 130)).save(buf, "JPEG")
        status, body = self.call("/api/detect", buf.getvalue(), "image/jpeg")
        self.assertEqual(status, 200)
        data = json.loads(body)
        self.assertTrue(data["adapted"])
        self.assertEqual((data["width"], data["height"]), (640, 480))
        self.assertIsInstance(data["detections"], list)

    def test_detect_rejects_bad_input(self):
        self.assertEqual(self.call("/api/detect", b"not an image", "image/png")[0], 400)
        self.assertEqual(self.call("/api/detect", b"x", "text/plain")[0], 415)
        self.assertEqual(self.call("/api/detect?sample=does-not-exist")[0], 404)

    def test_site_code_revalidates_but_media_is_cacheable(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/api/health", timeout=60) as r:
            self.assertEqual(r.headers.get("Cache-Control"), "no-cache")
        req = urllib.request.Request(f"http://127.0.0.1:{self.port}/media/does-not-exist.mp4")
        try:
            urllib.request.urlopen(req, timeout=60)
        except urllib.error.HTTPError as e:
            self.assertIsNone(e.headers.get("Cache-Control"))

    def test_samples_and_showcase_are_json(self):
        self.assertIsInstance(json.loads(self.call("/api/samples")[1]), list)
        self.assertIn("videos", json.loads(self.call("/api/showcase")[1]))


if __name__ == "__main__":
    unittest.main()
