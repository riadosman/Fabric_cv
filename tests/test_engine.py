"""Pre/post-processing of the ONNX Runtime port (no model needed, except the last class)."""
from __future__ import annotations

import io
import unittest

import numpy as np
from PIL import Image

from fabric_demo import engine
from fabric_demo.engine import (IMAGE_HEIGHT, IMAGE_WIDTH, decode, fit_to_frame, letterbox, load_rgb, nms,
                                resize_area, resize_linear)


class LetterboxTest(unittest.TestCase):
    def test_strip_is_scaled_without_padding(self):
        img, gain, pad = letterbox(np.zeros((1000, 1000, 3), np.uint8), 1024)
        self.assertEqual(img.shape, (1024, 1024, 3))
        self.assertAlmostEqual(gain, 1.024)
        self.assertEqual(pad, (0, 0))

    def test_global_view_is_padded_top_and_bottom(self):
        img, gain, (left, top) = letterbox(np.full((667, 1632, 3), 200, np.uint8), 1024)
        self.assertAlmostEqual(gain, 1024 / 1632)
        self.assertEqual((left, top), (0, 302))                  # 667 * gain = 418.5 -> 419 rows
        self.assertTrue((img[:top] == engine.PAD_VALUE).all())
        self.assertTrue((img[top:top + 419] == 200).all())
        self.assertTrue((img[top + 419:] == engine.PAD_VALUE).all())


class ResizeTest(unittest.TestCase):
    def test_constant_image_stays_constant(self):
        out = resize_linear(np.full((667, 1632, 3), 77, np.uint8), 1024, 418)
        self.assertEqual(out.shape, (418, 1024, 3))
        self.assertTrue((out == 77).all())

    def test_area_resize_averages_blocks(self):
        img = np.zeros((4, 4, 3), np.uint8)
        img[:2, :2] = 200                                       # one bright 2x2 block
        np.testing.assert_array_equal(resize_area(img, 2, 2)[..., 0], [[200, 0], [0, 0]])
        self.assertTrue((resize_area(np.full((1000, 2446, 3), 91, np.uint8), 1632, 667) == 91).all())

    def test_area_resize_weights_partial_pixels(self):
        img = np.array([[0, 90, 180]], np.uint8)[..., None].repeat(3, 2)   # 3 px -> 2 px, 1.5 px per cell
        np.testing.assert_array_equal(resize_area(img, 2, 1)[0, :, 0], [30, 150])

    def test_downscale_keeps_a_horizontal_gradient_monotonic(self):
        row = np.linspace(0, 255, 1632).astype(np.uint8)
        img = np.repeat(np.repeat(row[None, :, None], 667, 0), 3, 2)
        out = resize_linear(img, 1024, 418)[0, :, 0].astype(int)
        self.assertTrue((np.diff(out) >= 0).all())


class DecodeTest(unittest.TestCase):
    @staticmethod
    def raw(rows):
        """rows: (cx, cy, w, h, class, score) -> (24, anchors) like the model output."""
        out = np.zeros((24, len(rows)), np.float32)
        for i, (cx, cy, w, h, c, s) in enumerate(rows):
            out[:4, i] = (cx, cy, w, h)
            out[4 + c, i] = s
        return out

    def test_decodes_xywh_to_xyxy_and_filters_by_confidence(self):
        boxes, scores, cls = decode(self.raw([(100, 50, 20, 10, 1, 0.9), (300, 300, 10, 10, 2, 0.01)]),
                                    conf=0.05, iou=0.65, max_det=300)
        np.testing.assert_allclose(boxes, [[90, 45, 110, 55]])
        np.testing.assert_allclose(scores, [0.9], rtol=1e-6)
        self.assertEqual(cls.tolist(), [1])

    def test_nms_is_per_class(self):
        rows = [(100, 100, 40, 40, 1, 0.9), (102, 100, 40, 40, 1, 0.8), (102, 100, 40, 40, 3, 0.7)]
        _, scores, cls = decode(self.raw(rows), conf=0.05, iou=0.65, max_det=300)
        self.assertEqual(cls.tolist(), [1, 3])
        np.testing.assert_allclose(scores, [0.9, 0.7], rtol=1e-6)

    def test_nms_respects_the_limit(self):
        boxes = np.array([[i * 50, 0, i * 50 + 10, 10] for i in range(10)], float)
        self.assertEqual(len(nms(boxes, np.linspace(1, 0.1, 10), 0.5, 3)), 3)


class FitToFrameTest(unittest.TestCase):
    def test_photo_is_centred_and_maps_back(self):
        img = np.zeros((600, 900, 3), np.uint8)
        frame, s, (ox, oy) = fit_to_frame(img)
        self.assertEqual(frame.shape, (IMAGE_HEIGHT, IMAGE_WIDTH, 3))
        self.assertAlmostEqual(s, 1000 / 600)
        self.assertEqual((ox, oy), ((IMAGE_WIDTH - 1500) // 2, 0))
        x, y = 450 * s + ox, 300 * s + oy                     # image centre in frame coordinates
        self.assertAlmostEqual((x - ox) / s, 450)
        self.assertAlmostEqual((y - oy) / s, 300)

    def test_load_rgb_reads_png_bytes(self):
        buf = io.BytesIO()
        Image.new("L", (8, 4), 9).save(buf, "PNG")
        arr = load_rgb(buf.getvalue())
        self.assertEqual(arr.shape, (4, 8, 3))


@unittest.skipUnless(engine.MODEL_PATH.exists(), "model.onnx not downloaded")
class ModelSmokeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.det = engine.FabricDetector()

    def test_native_frame(self):
        rng = np.random.default_rng(0)
        img = rng.normal(128, 12, (IMAGE_HEIGHT, IMAGE_WIDTH, 3)).clip(0, 255).astype(np.uint8)
        p = self.det.predict(img)
        self.assertFalse(p.adapted)
        self.assertEqual(p.boxes.shape[1:], (4,))
        self.assertTrue(((p.categories >= 1) & (p.categories <= 20)).all())

    def test_other_sizes_are_adapted_and_boxes_stay_inside(self):
        img = np.full((480, 640, 3), 140, np.uint8)
        img[200:260, 300:380] = 40                              # a dark blot
        p = self.det.predict(img)
        self.assertTrue(p.adapted)
        self.assertEqual((p.width, p.height), (640, 480))
        if len(p.boxes):
            self.assertTrue((p.boxes[:, [0, 2]] <= 640).all() and (p.boxes[:, [1, 3]] <= 480).all())


if __name__ == "__main__":
    unittest.main()
