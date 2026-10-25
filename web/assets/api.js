// Backend access with an offline fallback.
// Mock mode is used when the page URL has ?mock=1 or when /api/health cannot
// be reached. A later GET failure also falls back to mock data for that call.
// /api/detect never falls back silently once the backend is known to be up:
// real errors are shown to the user.

import { API, MOCK, LOOM_FRAME } from './config.js';

const forced = new URLSearchParams(window.location.search).get('mock') === '1';
let mockMode = forced;
const listeners = new Set();

export const isMock = () => mockMode;
export const isForcedMock = () => forced;
export function onMockChange(fn) {
  listeners.add(fn);
  if (mockMode) fn(true);
}

function enterMock(reason) {
  console.warn(`[demo] ${reason}. Using offline demo data from /mock.`);
  if (!mockMode) {
    mockMode = true;
    listeners.forEach((fn) => fn(true));
  }
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function fetchJSON(url, { method = 'GET', body, contentType, timeoutMs = 20000 } = {}) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = { Accept: 'application/json' };
    if (contentType) headers['Content-Type'] = contentType;
    const res = await fetch(url, { method, body, headers, signal: ctrl.signal, cache: 'no-cache' });
    // Parse leniently: some static servers label JSON as text/plain, and an
    // HTML error page simply fails to parse.
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = null; }
    if (!res.ok) {
      const msg = data && typeof data.error === 'string' ? data.error : `HTTP ${res.status}`;
      throw new ApiError(msg, res.status);
    }
    if (data === null) throw new ApiError('Response was not JSON', res.status);
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function getWithFallback(key) {
  if (!mockMode) {
    try {
      return await fetchJSON(API[key]);
    } catch (err) {
      enterMock(`${API[key]} failed (${err.message})`);
    }
  }
  return fetchJSON(MOCK[key]);
}

/** Probes the backend once; returns the health payload (real or mock). */
export async function init() {
  return getWithFallback('health');
}

export const getSamples = () => getWithFallback('samples');
export const getShowcase = () => getWithFallback('showcase');

/** Any JSON file by URL (timelines). No mock fallback: the URL comes from the showcase payload. */
export const getJSONUrl = (url) => fetchJSON(url);

// ---------------------------------------------------------------- detect --

let mockDetectCache = null;
async function mockDetections() {
  if (!mockDetectCache) mockDetectCache = fetchJSON(MOCK.detect);
  return mockDetectCache;
}
/** Offline detections keyed by sample id (used to paint placeholder images). */
export const getMockDetections = () => mockDetections();

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const clone = (o) => JSON.parse(JSON.stringify(o));

export async function detectSample(id) {
  if (mockMode) {
    const all = await mockDetections();
    await wait(700);
    if (!all[id]) throw new ApiError(`Unknown sample "${id}"`, 404);
    return { ...clone(all[id]), _mock: true };
  }
  return fetchJSON(`${API.detect}?sample=${encodeURIComponent(id)}`, { method: 'POST', timeoutMs: 90000 });
}

/**
 * Uploads the raw file as the request body (not multipart).
 * `dims` = decoded {width, height} of the local image; used only by mock mode.
 */
export async function detectFile(file, contentType, dims) {
  if (mockMode) {
    await wait(900);
    return mockUploadResponse(dims);
  }
  return fetchJSON(API.detect, { method: 'POST', body: file, contentType, timeoutMs: 90000 });
}

// Placeholder boxes for uploads in offline mode, clearly flagged as not real output.
function mockUploadResponse({ width, height }) {
  const ratio = width / height;
  const loom = LOOM_FRAME.width / LOOM_FRAME.height;
  const box = (fx1, fy1, fx2, fy2) => [fx1 * width, fy1 * height, fx2 * width, fy2 * height].map((v) => Math.round(v));
  return {
    width,
    height,
    adapted: Math.abs(ratio - loom) / loom > 0.02 || width !== LOOM_FRAME.width,
    latency_ms: null,
    provider: 'mock',
    detections: [
      { id: 0, class_id: 2, class_name: 'stain', score: 0.62, box: box(0.58, 0.36, 0.67, 0.5) },
      { id: 1, class_id: 4, class_name: 'knot', score: 0.41, box: box(0.24, 0.62, 0.27, 0.68) },
      { id: 2, class_id: 19, class_name: 'abrasion-mark', score: 0.18, box: box(0.1, 0.14, 0.22, 0.2) },
    ],
    _mock: true,
  };
}
