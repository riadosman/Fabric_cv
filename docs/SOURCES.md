# Sources and licences of downloaded media

Collected 2026-10-23 for the fabric-defect-detection marketing demo. Every downloaded
file or group is listed below. If a licence is not stated by the source, the table says
"not stated". Nothing downloaded was executed; archives and listings were treated as
data only.

## Summary

| Local path | What | Source | Author / uploader | Licence (exact) | Licence URL | Attribution required | Notes |
|---|---|---|---|---|---|---|---|
| `data/samples/tianchi/01-…jpg` … `20-…jpg` (66 files) | Real Tianchi Round-1 cloth images with defects, 2446×1000 px JPEG | Kaggle mirror `katexu/cloth-train`: https://www.kaggle.com/datasets/katexu/cloth-train (folders `train-20200507T002124Z-00{1,2,3}/train/`) | Kaggle user "Kate" (`katexu`), uploaded 2020-05-07. Original data: Alibaba Tianchi, 2019 Guangdong Industrial Intelligent Manufacturing Innovation Competition, Cloth Flaw Detection (2019 广东工业智造创新大赛 布匹疵点智能识别), https://tianchi.aliyun.com/competition/entrance/231748/introduction | Kaggle page: "Unknown". Original Tianchi terms: not stated / not verified (Tianchi requires a login to view the data terms) | n/a | Not stated | **Tianchi dataset terms unknown: demo/internal use only. Do not publish these images publicly (website, social media, brochures) until the Tianchi data-use terms are checked.** The images are a third-party re-upload, so the uploader probably could not grant a licence. |
| `data/samples/tianchi/00-normal-1.jpg` … `00-normal-6.jpg` (6 files) | Defect-free ("normal") Tianchi Round-1 images, 2446×1000 px | Kaggle mirror `katexu/cloth-normal`: https://www.kaggle.com/datasets/katexu/cloth-normal (folder `normal_Images/`) | Kaggle user "Kate" (`katexu`); original Alibaba Tianchi (same competition) | Kaggle page: "Unknown"; original terms not stated / not verified | n/a | Not stated | Same restriction as above: demo/internal use only until the terms are checked. |
| `data/samples/tianchi/annotations.json` | Bounding boxes for the 66 defect images (81 boxes) | Derived from `train_coco.json` in `katexu/cloth-train` (folder `annotations-20200507T021735Z-001/annotations/`) | Kaggle user "Kate" (COCO conversion); original annotations by Tianchi | Kaggle page: "Unknown"; original terms not stated | n/a | Not stated | Same restriction. See the format notes below. |
| `data/_downloads/kaggle_katexu_cloth-train/train_coco.json` | Full COCO annotation file of the mirror (5145 images, 8211 boxes, 20 categories, all 2446×1000). Kept so more samples can be chosen later | Same as above | Same as above | Kaggle page: "Unknown" | n/a | Not stated | SHA-256 `FC1818BDF24D94B2F8A084030AE0218F00327D639F8469020B61C884F402EF03`. Internal use only. |
| `web/media/broll/fabric-inspection-machine.mp4` (+ `.jpg` poster) | Worker at a fabric inspection machine (backlit inspection table) in a textile factory. 1920×1080, 25 fps, 15.2 s, 3.5 MB, no audio | Pexels video 32243765, "Fabric Inspection in Modern Textile Factory": https://www.pexels.com/video/fabric-inspection-in-modern-textile-factory-32243765/ (file https://videos.pexels.com/video-files/32243765/13751635_1920_1080_25fps.mp4) | Usman AbdulrasheedGambo (Pexels) | Pexels License | https://www.pexels.com/license/ | Not required (optional credit: "Video by Usman AbdulrasheedGambo on Pexels") | Remuxed without re-encoding; audio/data tracks removed. An identifiable worker appears: do not imply he or his employer endorses the product, and do not show him in a bad light. |
| `web/media/broll/fabric-roll-closeup.mp4` (+ `.jpg`) | Close-up of a fabric roll being rolled out on a table. 2048×1080, 25 fps, 12.9 s, 6.0 MB, no audio | Pexels video 7775093, "Close up of a Roll of Fabric being Rolled Out": https://www.pexels.com/video/close-up-of-a-roll-of-fabric-being-rolled-out-7775093/ (file https://videos.pexels.com/video-files/7775093/7775093-hd_2048_1080_25fps.mp4) | Ron Lach (Pexels) | Pexels License | https://www.pexels.com/license/ | Not required (optional: "Video by Ron Lach on Pexels") | Remuxed, no audio. The aspect ratio is about 1.9:1, slightly wider than 16:9; use `object-fit: cover`. Only hands are visible. |
| `web/media/broll/automated-weaving-loom.mp4` (+ `.jpg`) | Industrial automated loom weaving; fabric moving towards the camera. 1920×1080, 50 fps, 8.4 s, 8.2 MB, no audio | Pexels video 32243781, "Industrial Textile Factory Automated Weaving": https://www.pexels.com/video/industrial-textile-factory-automated-weaving-32243781/ (file https://videos.pexels.com/video-files/32243781/13751578_1920_1080_50fps.mp4) | Usman AbdulrasheedGambo (Pexels) | Pexels License | https://www.pexels.com/license/ | Not required (optional: "Video by Usman AbdulrasheedGambo on Pexels") | Remuxed, no audio/data tracks. |
| `web/media/broll/weaving-warp-closeup.mp4` (+ `.jpg`) | High-speed weaving machine, close-up of white warp threads. 1920×1080, 30 fps, 10.0 s, 18.7 MB, no audio | Pexels video 30183333, "High-Speed Textile Weaving Machine in Action": https://www.pexels.com/video/high-speed-textile-weaving-machine-in-action-30183333/ (file https://videos.pexels.com/video-files/30183333/12943137_1920_1080_30fps.mp4) | Nova lv (Pexels) | Pexels License | https://www.pexels.com/license/ | Not required (optional: "Video by Nova lv on Pexels") | The original was 37 MB, so it was re-encoded with FFmpeg (libx264, CRF 23, preset slow, yuv420p, faststart, audio removed). The license allows modification. |

Poster frames (`web/media/broll/*.jpg`) are single frames taken at 40 % of each clip's duration
from the files above. They have the same source and licence as their video.

### Pexels License: key terms (checked 2026-10-23)

These terms come from https://www.pexels.com/license/:

- What is allowed:
  - "All photos and videos on Pexels are free to use."
  - "Attribution is not required."
  - "You can modify the photos and videos from Pexels."
- What is not allowed:
  - showing identifiable people in a bad light or in an offensive way
  - selling unaltered copies
  - implying that people or brands in the footage endorse the product
  - redistributing the footage on other stock or wallpaper platforms
  - using it as a trademark or business name

## Tianchi sample set: contents and format

The set has 72 images, all verified with Pillow: each one fully decodes, is RGB and is
exactly 2446×1000 px. The total size is about 77 MB.

- 66 defect images. Each image has boxes of one class only, with 1 to 3 boxes per image. Images with larger, more visible boxes were picked first.
- 6 defect-free images (`00-normal-*.jpg`). They have no entries in `annotations.json`.

The category IDs follow the model's 1..20 taxonomy (`hazemaaa/fabric-defect-detection`, `fdd/data/labels.py`). `yolo_class_index` = `category_id - 1`.

| category_id | English name | Chinese (as in the mirror's COCO file) | images | boxes |
|---|---|---|---|---|
| 1 | hole | 破洞 | 6 | 8 |
| 2 | stain | 油渍/水渍/污渍 | 6 | 9 |
| 3 | three-silk | 三丝 | 3 | 4 |
| 4 | knot | 结头 | 3 | 3 |
| 5 | flower-board-skip | 花板跳 | 3 | 4 |
| 6 | hundred-feet | 百脚 | 3 | 3 |
| 7 | hairball | 毛粒 | 3 | 3 |
| 8 | coarse-warp | 粗经 | 3 | 5 |
| 9 | loose-warp | 松经 | 3 | 3 |
| 10 | broken-warp | 断经 | 3 | 3 |
| 11 | hanging-warp | 吊经 | 3 | 3 |
| 12 | coarse-weft | 粗维 | 3 | 5 |
| 13 | weft-shrink | 纬缩 | 3 | 3 |
| 14 | starch-spot | 浆斑 | 3 | 3 |
| 15 | warping-knot | 整经结 | 3 | 5 |
| 16 | star-skip | 星跳/跳花 | 3 | 3 |
| 17 | broken-spandex | 断氨纶 | 3 | 3 |
| 18 | density-band | 浪纹档/稀密档/色差档 | 3 | 3 |
| 19 | abrasion-mark | 轧痕/磨痕/修痕/烧毛痕 | 3 | 4 |
| 20 | misc-weave | 死皱/云织/双经/双纬/筘路/跳纱/纬纱不良 | 3 | 4 |

`annotations.json` is a list with one entry per box:

```json
{"file": "01-hole-1.jpg", "original_file": "9c4e96faebe7c8f21335072221.jpg",
 "defect_name_cn": "破洞", "category_id": 1, "category_name_en": "hole",
 "yolo_class_index": 0, "bbox": [x1, y1, x2, y2]}
```

- `bbox` is in pixels of the 2446×1000 image, as `[x1, y1, x2, y2]`. It was converted from the COCO `[x, y, w, h]` format.
- The mirror's COCO file stores only the merged 20 group names. The original fine-grained name of each box, for example "水渍" or "油渍" inside stain, is not available. So `defect_name_cn` holds the group name.
- A visual spot-check was done: crops of the first box of every image, drawn on a contact sheet. The boxes sat on visible defects such as holes, threads and knots.
- Stain boxes in this dataset are often large and faint, so stains are less visible than holes.

The defect-free images map to the originals in sorted order:

| Local file | Original file |
|---|---|
| `00-normal-1.jpg` | `04ba5b526656df860841020361.jpg` |
| `00-normal-2.jpg` | `063682866349cc7e0935372935.jpg` |
| `00-normal-3.jpg` | `07919b19b3f424000957572882.jpg` |
| `00-normal-4.jpg` | `0812a17b0913bbe71428322904.jpg` |
| `00-normal-5.jpg` | `0a3872d41f22873f0835493445.jpg` |
| `00-normal-6.jpg` | `0ae89dc83e6ad4590928454974.jpg` |

## How it was obtained

- Kaggle's public API was used without credentials, one file at a time. The URL pattern was `https://www.kaggle.com/api/v1/datasets/download/<owner>/<dataset>/<url-encoded path>`.
- Some responses came back zip-wrapped. They were extracted with `tar`, and each file's size was checked against the Kaggle listing.
- In total about 80 MB of images, 0.4 MB of annotation zip and 75 MB of raw Pexels clips were downloaded. Raw clips and unused images were deleted afterwards.

## Checked and not used

- **GitHub:** repositories from this competition hold code and annotations, but no Round-1 raw images.
  - `chuliuT/Tianchi_Fabric_defects_detection` has only Round-2 (复赛) annotations. Those are printed fabric at 4096 px wide, a different dataset.
  - `7ossamelnagarpro/fabric-defect-detection` is the model author's training repo. It does not ship any images.
- **Hugging Face:** no mirror of the Tianchi cloth dataset was found.
  - The model repo and its Space have no sample images.
  - `JZSaclay/Tianchi_*` holds unrelated tabular data.
- **Kaggle `hcyl1025/guangdong-round1*`:** these are the *2018* Guangdong aluminium-profile defect data, not cloth.
- **Kaggle `katexu/dataset` ("ClothTrainData"):** this holds the same images and is labelled "CC0: Public Domain" by the uploader. Because it is a re-upload of third-party competition data, that CC0 label is not trusted. The `katexu/cloth-train` copy was used instead because it includes the annotations.
- **Wikimedia Commons:** the loom videos found are mostly historic or museum footage at low resolution. They were not needed.
- **Pixabay:** blocked automated access (HTTP 403). It was not used.
