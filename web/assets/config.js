// Site-wide configuration.
//
// BRAND_NAME is the ONLY place the product name lives. Every element marked
// [data-brand] in index.html, the document title and the CSV report name are
// filled from it at runtime.
// "LoomSight" is a PLACEHOLDER brand: it must be trademark-checked before any
// public or commercial use.
export const BRAND_NAME = 'LoomSight';

// Backend endpoints (same origin).
export const API = {
  health: '/api/health',
  samples: '/api/samples',
  showcase: '/api/showcase',
  detect: '/api/detect',
};

// Offline demo data, used with ?mock=1 or when the API cannot be reached.
// Paths are relative to index.html so they also work from a sub-folder.
export const MOCK = {
  health: 'mock/health.json',
  samples: 'mock/samples.json',
  showcase: 'mock/showcase.json',
  detect: 'mock/detect.json',
};

// Fallbacks only. The live panel reads grading limits from the timeline JSON
// `rules` object; these values apply only to keys that object leaves out.
// min_grading_m: metres to inspect before a provisional grade is shown, so a
// single early defect on a short length does not flash "Reject".
// alert_min_points: points at or above which a defect raises a "major defect"
// alert on the live page (the backend's config/grading.json value wins).
export const FALLBACK_RULES = { grade_a_max: 20, grade_b_max: 40, min_grading_m: 3, alert_min_points: 4 };

// Client-side upload guard (the backend may enforce its own limit).
export const UPLOAD_MAX_BYTES = 20 * 1024 * 1024;
export const UPLOAD_TYPES = ['image/jpeg', 'image/png'];

// Native frame of the loom camera images the model was trained on.
export const LOOM_FRAME = { width: 2446, height: 1000 };

// Fallback client-side confidence filter for "Try it yourself" (the backend's
// /api/health `min_score` wins when present).
export const DEFAULT_CONFIDENCE = 0.2;
