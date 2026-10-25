// "Try it yourself": samples, upload, client-side confidence filter and a
// canvas result view linked to a results table.

import { isMock, detectSample, detectFile, getMockDetections } from './api.js';
import { UPLOAD_MAX_BYTES, UPLOAD_TYPES, DEFAULT_CONFIDENCE, LOOM_FRAME } from './config.js';
import { placeholderImage, hashString } from './fabric.js';
import { inkFor, hexToRgb } from './classes.js';

export function providerLabel(p) {
  const s = String(p || '');
  if (!s) return 'Unknown';
  if (/mock/i.test(s)) return 'Offline mock';
  if (/tensorrt/i.test(s)) return 'GPU (TensorRT)';
  if (/cuda/i.test(s)) return 'GPU (CUDA)';
  if (/dml|directml/i.test(s)) return 'GPU (DirectML)';
  if (/cpu/i.test(s)) return 'CPU';
  return s.replace(/ExecutionProvider$/, '');
}

function friendlyError(err) {
  if (!err) return 'Something went wrong. Please try again.';
  if (err.name === 'AbortError') return 'The inspection took too long and was stopped. Please try again.';
  if (err.name === 'TypeError') return 'Could not reach the inspection service. Check your connection and try again.';
  const detail = err.message && !/^HTTP \d+$/.test(err.message) ? ` (${err.message})` : '';
  switch (err.status) {
    case 400:
    case 422:
      return `This image could not be inspected${detail}. Please try another JPG or PNG.`;
    case 404:
      return `That sample is no longer available${detail}.`;
    case 413:
      return 'That image is too large for the inspection service. Please try a smaller file.';
    case 415:
      return 'That file type is not supported. Please use a JPG or PNG image.';
    case 429:
      return 'The inspection engine is busy. Please wait a few seconds and try again.';
    default:
      if (err.status >= 500) return `The inspection engine hit a problem${detail}. Please try again in a moment.`;
      return err.message || 'Something went wrong. Please try again.';
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Image failed to load: ${src}`));
    img.src = src;
  });
}

function guessType(file) {
  if (file.type) return file.type;
  const n = file.name.toLowerCase();
  if (/\.jpe?g$/.test(n)) return 'image/jpeg';
  if (/\.png$/.test(n)) return 'image/png';
  return '';
}

const rgba = (hex, a) => {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

export function initTryIt({ samples, classes, health }) {
  const $ = (id) => document.getElementById(id);
  const el = {
    engine: $('engine-text'),
    engineChip: $('engine-chip'),
    gallery: $('sample-grid'),
    drop: $('dropzone'),
    file: $('file-input'),
    conf: $('conf'),
    confOut: $('conf-out'),
    result: $('try-result'),
    stage: $('try-stage'),
    empty: $('stage-empty'),
    canvas: $('try-canvas'),
    loading: $('stage-loading'),
    error: $('try-error'),
    chips: $('try-chips'),
    adapted: $('note-adapted'),
    mock: $('note-mock'),
    tableWrap: $('table-wrap'),
    tbody: $('det-body'),
    live: $('try-live'),
  };
  if (!el.stage) return;
  const ctx = el.canvas.getContext('2d');

  let token = 0;
  let view = null; // { img, iw, ih, coordW, coordH, resp }
  let threshold = DEFAULT_CONFIDENCE;
  let hoverId = null;
  let objectUrl = null;
  let mockDet = null;
  let dpr = 1;

  // ------------------------------------------------------------- engine --
  if (health) {
    const model = health.brand_model || 'Detector';
    el.engine.textContent = isMock() ? `${model} · offline demo data` : `${model} · ${providerLabel(health.provider)}`;
    el.engineChip.dataset.state = isMock() ? 'mock' : 'ok';
  } else {
    el.engine.textContent = 'Inspection engine status unknown';
    el.engineChip.dataset.state = 'error';
  }

  // ------------------------------------------------------------ gallery --
  const list = Array.isArray(samples) ? samples.filter((s) => s && s.id) : [];
  const sampleButtons = [];

  async function placeholderFor(sample, caption) {
    if (isMock() && !mockDet) {
      try {
        mockDet = await getMockDetections();
      } catch {
        mockDet = {};
      }
    }
    const resp = mockDet && mockDet[sample.id];
    const defects = resp ? resp.detections.filter((d) => d.score >= 0.3) : [];
    return placeholderImage({
      fullW: sample.width || LOOM_FRAME.width,
      fullH: sample.height || LOOM_FRAME.height,
      scale: 0.5,
      seed: hashString(sample.id),
      defects,
      caption,
    });
  }

  async function renderGallery() {
    if (!list.length) {
      el.gallery.innerHTML = '<p class="muted">No sample images are available right now. You can still upload your own.</p>';
      return;
    }
    for (const sample of list) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sample';
      b.setAttribute('aria-pressed', 'false');
      const fig = document.createElement('span');
      fig.className = 'sample-thumb';
      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.width = 300;
      img.height = 123;
      fig.append(img);
      const label = document.createElement('span');
      label.className = 'sample-label';
      label.textContent = sample.title || sample.id;
      b.append(fig, label);
      b.setAttribute('aria-label', `Inspect sample: ${sample.title || sample.id}`);
      b.addEventListener('click', () => selectSample(sample, b));
      el.gallery.append(b);
      sampleButtons.push(b);

      const usePlaceholder = async () => {
        const c = await placeholderFor(sample, '');
        img.src = c.toDataURL('image/jpeg', 0.82);
      };
      if (isMock() || !sample.thumb) usePlaceholder();
      else {
        img.onerror = () => {
          img.onerror = null;
          usePlaceholder();
        };
        img.src = sample.thumb;
      }
    }
  }
  renderGallery();

  function setPressed(btn) {
    sampleButtons.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  }

  // -------------------------------------------------------------- state --
  function setLoading(on) {
    el.loading.hidden = !on;
    el.result.setAttribute('aria-busy', String(on));
    el.stage.classList.toggle('is-loading', on);
    if (on) el.empty.hidden = true;
  }
  function showError(msg) {
    el.error.hidden = !msg;
    el.error.textContent = msg || '';
    if (msg && !view) el.empty.hidden = false;
  }
  function resetResults() {
    hoverId = null;
    el.chips.hidden = true;
    el.adapted.hidden = true;
    el.mock.hidden = true;
    el.tableWrap.hidden = true;
    el.tbody.replaceChildren();
  }

  // ------------------------------------------------------------- sample --
  async function selectSample(sample, btn) {
    const my = ++token;
    setPressed(btn);
    showError('');
    resetResults();
    view = null;
    el.canvas.hidden = true;
    setLoading(true);

    const imgPromise = (async () => {
      if (isMock() || !sample.url) {
        return { img: await placeholderFor(sample, isMock() ? '' : 'Sample image unavailable'), placeholder: true };
      }
      try {
        return { img: await loadImage(sample.url), placeholder: false };
      } catch (e) {
        console.warn('[demo]', e.message);
        return { img: await placeholderFor(sample, 'Sample image unavailable'), placeholder: true };
      }
    })();

    imgPromise.then((im) => {
      if (my !== token || view) return;
      showImage(im, sample);
    });

    try {
      const resp = await detectSample(sample.id);
      if (my !== token) return;
      let im = await imgPromise;
      if (my !== token) return;
      if (!im.placeholder && resp.image_url && resp.image_url !== sample.url) {
        try {
          im = { img: await loadImage(resp.image_url), placeholder: false };
        } catch {
          /* keep the sample image */
        }
        if (my !== token) return;
      }
      showImage(im, sample);
      setResponse(resp);
    } catch (err) {
      if (my !== token) return;
      console.error('[demo] detect failed', err);
      setLoading(false);
      showError(friendlyError(err));
    }
  }

  function showImage(im, sample) {
    const iw = im.img.naturalWidth || im.img.width;
    const ih = im.img.naturalHeight || im.img.height;
    view = {
      img: im.img,
      iw,
      ih,
      placeholder: im.placeholder,
      coordW: im.placeholder ? (sample && sample.width) || LOOM_FRAME.width : iw,
      coordH: im.placeholder ? (sample && sample.height) || LOOM_FRAME.height : ih,
      resp: null,
    };
    el.empty.hidden = true;
    el.canvas.hidden = false;
    draw();
  }

  // ------------------------------------------------------------- upload --
  async function handleFile(file) {
    if (!file) return;
    const type = guessType(file);
    if (!UPLOAD_TYPES.includes(type)) {
      showError('Please choose a JPG or PNG image.');
      return;
    }
    if (file.size > UPLOAD_MAX_BYTES) {
      showError(`That image is ${(file.size / 1048576).toFixed(1)} MB. Please use a file under ${Math.round(UPLOAD_MAX_BYTES / 1048576)} MB.`);
      return;
    }
    const my = ++token;
    setPressed(null);
    showError('');
    resetResults();
    view = null;
    el.canvas.hidden = true;
    setLoading(true);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = URL.createObjectURL(file);
    let img;
    try {
      img = await loadImage(objectUrl);
    } catch {
      if (my !== token) return;
      setLoading(false);
      showError('That file could not be read as an image. Please try another JPG or PNG.');
      return;
    }
    if (my !== token) return;
    showImage({ img, placeholder: false }, null);
    try {
      const resp = await detectFile(file, type, { width: view.iw, height: view.ih });
      if (my !== token) return;
      setResponse(resp);
    } catch (err) {
      if (my !== token) return;
      console.error('[demo] detect failed', err);
      setLoading(false);
      showError(friendlyError(err));
    }
  }

  el.file.addEventListener('change', () => {
    handleFile(el.file.files && el.file.files[0]);
    el.file.value = '';
  });
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  ['dragenter', 'dragover'].forEach((type) =>
    el.drop.addEventListener(type, (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      el.drop.classList.add('is-over');
    }),
  );
  ['dragleave', 'dragend'].forEach((type) =>
    el.drop.addEventListener(type, (e) => {
      if (e.type === 'dragleave' && el.drop.contains(e.relatedTarget)) return;
      el.drop.classList.remove('is-over');
    }),
  );
  el.drop.addEventListener('drop', (e) => {
    e.preventDefault();
    el.drop.classList.remove('is-over');
    const f = e.dataTransfer.files && e.dataTransfer.files[0];
    handleFile(f);
  });
  // A file dropped next to the drop zone must not navigate away from the page.
  window.addEventListener('dragover', (e) => {
    if (hasFiles(e)) e.preventDefault();
  });
  window.addEventListener('drop', (e) => {
    if (hasFiles(e) && !el.drop.contains(e.target)) e.preventDefault();
  });

  // ------------------------------------------------------------ results --
  function setResponse(resp) {
    if (!view) return;
    const dets = Array.isArray(resp.detections) ? resp.detections : [];
    view.resp = {
      ...resp,
      detections: dets
        .filter((d) => d && Array.isArray(d.box) && d.box.length === 4)
        .map((d, i) => ({ ...d, id: d.id ?? i, score: Number(d.score) || 0, box: d.box.map(Number) })),
    };
    if (view.placeholder) {
      view.coordW = Number(resp.width) || view.coordW;
      view.coordH = Number(resp.height) || view.coordH;
    } else if (resp.width && resp.height && (Number(resp.width) !== view.iw || Number(resp.height) !== view.ih)) {
      console.warn(
        `[demo] Response size ${resp.width}x${resp.height} differs from the decoded image ${view.iw}x${view.ih}; ` +
          'boxes are drawn in the decoded image coordinates (contract: original image pixels).',
      );
    }
    setLoading(false);
    renderResults(true);
  }

  const visible = () =>
    view && view.resp ? view.resp.detections.filter((d) => d.score >= threshold - 1e-9).sort((a, b) => b.score - a.score) : [];

  function renderResults(announce = false) {
    if (!view || !view.resp) return;
    const resp = view.resp;
    const dets = visible();
    if (hoverId !== null && !dets.some((d) => d.id === hoverId)) hoverId = null;
    const classCount = new Set(dets.map((d) => d.class_id ?? d.class_name)).size;

    const chip = (label, value, mod = '') => {
      const s = document.createElement('span');
      s.className = `rchip${mod ? ` rchip-${mod}` : ''}`;
      const v = document.createElement('strong');
      v.textContent = value;
      s.append(v, ` ${label}`);
      return s;
    };
    const latency = Number(resp.latency_ms);
    el.chips.replaceChildren(
      chip(dets.length === 1 ? 'detection' : 'detections', String(dets.length), dets.length ? 'alert' : ''),
      chip(classCount === 1 ? 'class' : 'classes', String(classCount)),
      chip('latency', Number.isFinite(latency) && resp.latency_ms !== null ? `${Math.round(latency)} ms` : 'n/a'),
      chip('', providerLabel(resp.provider), 'provider'),
      chip('confidence', `≥ ${threshold.toFixed(2)}`),
    );
    el.chips.hidden = false;
    el.adapted.hidden = !resp.adapted;
    el.mock.hidden = !resp._mock;

    if (!dets.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 5;
      td.className = 'empty-row';
      td.textContent = resp.detections.length
        ? `No detections at or above ${threshold.toFixed(2)}. Lower the confidence threshold to see weaker candidates.`
        : 'No defects detected in this image.';
      tr.append(td);
      el.tbody.replaceChildren(tr);
    } else {
      el.tbody.replaceChildren(
        ...dets.map((d, i) => {
          const tr = document.createElement('tr');
          tr.tabIndex = 0;
          tr.dataset.id = String(d.id);
          const color = classes.colorFor(d.class_id, d.class_name);
          tr.style.setProperty('--c', color);
          const [x1, y1, x2, y2] = d.box;
          const name = classes.labelFor(d.class_id, d.class_name);
          const cells = [
            String(i + 1),
            null,
            null,
            `${Math.round((x1 + x2) / 2)}, ${Math.round((y1 + y2) / 2)}`,
            `${Math.round(x2 - x1)} × ${Math.round(y2 - y1)}`,
          ];
          cells.forEach((c, ci) => {
            const td = document.createElement('td');
            if (ci === 1) {
              const wrap = document.createElement('span');
              wrap.className = 'cell-name';
              const sw = document.createElement('span');
              sw.className = 'chip';
              sw.setAttribute('aria-hidden', 'true');
              wrap.append(sw, name);
              td.append(wrap);
            } else if (ci === 2) {
              const bar = document.createElement('span');
              bar.className = 'conf-bar';
              bar.style.setProperty('--v', `${Math.round(d.score * 100)}%`);
              bar.setAttribute('aria-hidden', 'true');
              td.append(bar, d.score.toFixed(2));
            } else td.textContent = c;
            tr.append(td);
          });
          tr.setAttribute('aria-label', `${name}, confidence ${d.score.toFixed(2)}, centre ${cells[3]} pixels, size ${cells[4]} pixels`);
          tr.addEventListener('mouseenter', () => setHover(d.id, false));
          tr.addEventListener('mouseleave', () => setHover(null, false));
          tr.addEventListener('focus', () => setHover(d.id, false));
          tr.addEventListener('blur', () => setHover(null, false));
          return tr;
        }),
      );
    }
    el.tableWrap.hidden = false;
    if (announce) {
      el.live.textContent = `${dets.length} ${dets.length === 1 ? 'detection' : 'detections'} at confidence ${threshold.toFixed(2)} or higher.`;
    }
    syncRows();
    draw();
  }

  function syncRows() {
    el.tbody.querySelectorAll('tr[data-id]').forEach((tr) => tr.classList.toggle('is-hl', tr.dataset.id === String(hoverId)));
  }

  function setHover(id, fromCanvas) {
    if (id === hoverId) return;
    hoverId = id;
    syncRows();
    draw();
    if (fromCanvas && id !== null) {
      const row = el.tbody.querySelector(`tr[data-id="${CSS.escape(String(id))}"]`);
      if (row) {
        const wrap = el.tableWrap;
        const top = row.offsetTop;
        if (top < wrap.scrollTop || top + row.offsetHeight > wrap.scrollTop + wrap.clientHeight) {
          wrap.scrollTop = top - wrap.clientHeight / 2;
        }
      }
    }
  }

  // ------------------------------------------------------------- canvas --
  function draw() {
    if (!view) return;
    const availW = el.stage.clientWidth;
    if (!availW) return;
    const maxH = Math.max(220, window.innerHeight * 0.62);
    const scale = Math.min(availW / view.iw, maxH / view.ih);
    const dw = Math.max(1, Math.round(view.iw * scale));
    const dh = Math.max(1, Math.round(view.ih * scale));
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const cw = Math.round(dw * dpr);
    const ch = Math.round(dh * dpr);
    if (el.canvas.width !== cw || el.canvas.height !== ch) {
      el.canvas.width = cw;
      el.canvas.height = ch;
    }
    el.canvas.style.width = `${dw}px`;
    el.canvas.style.height = `${dh}px`;
    ctx.clearRect(0, 0, cw, ch);
    ctx.drawImage(view.img, 0, 0, cw, ch);
    if (!view.resp) return;
    const kx = cw / view.coordW;
    const ky = ch / view.coordH;
    const dets = visible();
    const showAllLabels = dets.length <= 12;
    const dim = hoverId !== null;
    for (const d of dets) if (d.id !== hoverId) drawBox(d, kx, ky, false, dim, showAllLabels && !dim);
    const h = dets.find((d) => d.id === hoverId);
    if (h) drawBox(h, kx, ky, true, false, true);
  }

  function drawBox(d, kx, ky, highlighted, dimmed, withLabel) {
    const [x1, y1, x2, y2] = d.box;
    const X = x1 * kx;
    const Y = y1 * ky;
    const W = Math.max(1, (x2 - x1) * kx);
    const H = Math.max(1, (y2 - y1) * ky);
    const color = classes.colorFor(d.class_id, d.class_name);
    ctx.save();
    ctx.globalAlpha = dimmed ? 0.3 : 1;
    if (highlighted) {
      ctx.fillStyle = rgba(color, 0.18);
      ctx.fillRect(X, Y, W, H);
      ctx.shadowColor = color;
      ctx.shadowBlur = 12 * dpr;
    }
    ctx.lineWidth = (highlighted ? 3 : 2) * dpr;
    ctx.strokeStyle = color;
    ctx.strokeRect(X, Y, W, H);
    ctx.shadowBlur = 0;
    if (W < 16 * dpr || H < 16 * dpr) {
      // halo so very small defects stay visible at this zoom level
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.lineWidth = 1.5 * dpr;
      ctx.beginPath();
      ctx.arc(X + W / 2, Y + H / 2, Math.max(W, H) / 2 + 9 * dpr, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (withLabel) {
      const text = `${classes.labelFor(d.class_id, d.class_name)} ${d.score.toFixed(2)}`;
      ctx.font = `600 ${Math.round(12 * dpr)}px ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`;
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(text).width + 10 * dpr;
      const th = 18 * dpr;
      let lx = Math.min(Math.max(0, X), el.canvas.width - tw);
      let ly = Y - th - 2 * dpr;
      if (ly < 0) ly = Math.min(el.canvas.height - th, Y + H + 2 * dpr);
      ctx.fillStyle = color;
      ctx.fillRect(lx, ly, tw, th);
      ctx.fillStyle = inkFor(color);
      ctx.fillText(text, lx + 5 * dpr, ly + th / 2 + 0.5);
    }
    ctx.restore();
  }

  function hitTest(e) {
    if (!view || !view.resp) return null;
    const r = el.canvas.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * view.coordW;
    const y = ((e.clientY - r.top) / r.height) * view.coordH;
    const tol = (10 / r.width) * view.coordW;
    let best = null;
    let bestArea = Infinity;
    for (const d of visible()) {
      const [x1, y1, x2, y2] = d.box;
      if (x >= x1 - tol && x <= x2 + tol && y >= y1 - tol && y <= y2 + tol) {
        const area = (x2 - x1) * (y2 - y1);
        if (area < bestArea) {
          bestArea = area;
          best = d;
        }
      }
    }
    return best;
  }

  el.canvas.addEventListener('pointermove', (e) => {
    const hit = hitTest(e);
    el.canvas.style.cursor = hit ? 'pointer' : 'default';
    setHover(hit ? hit.id : null, true);
  });
  el.canvas.addEventListener('pointerleave', () => setHover(null, true));
  el.canvas.addEventListener('click', (e) => {
    const hit = hitTest(e);
    setHover(hit ? hit.id : null, true);
  });

  // ------------------------------------------------------------- slider --
  const setThreshold = () => {
    threshold = Number(el.conf.value);
    el.confOut.textContent = threshold.toFixed(2);
    el.conf.setAttribute('aria-valuetext', threshold.toFixed(2));
    el.conf.style.setProperty('--p', `${((threshold - el.conf.min) / (el.conf.max - el.conf.min)) * 100}%`);
    renderResults(false);
  };
  // Counting threshold is a business rule served by the backend (config/grading.json).
  el.conf.value = String(health && Number.isFinite(health.min_score) ? health.min_score : DEFAULT_CONFIDENCE);
  el.conf.addEventListener('input', setThreshold);
  setThreshold();

  if ('ResizeObserver' in window) new ResizeObserver(() => draw()).observe(el.stage);
}
