// Canvas helpers that draw stylised woven fabric and defects.
// Used by the offline line simulator, offline sample placeholders and the
// defect-library illustrations. Everything drawn here is illustrative; none
// of it is model output.

export function seeded(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(s) {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const tileCache = new Map();

/** A seamless plain-weave tile (canvas). */
export function fabricTile({ size = 192, cell = 4, base = [204, 207, 211], seed = 7 } = {}) {
  const key = `${size}|${cell}|${base.join(',')}|${seed}`;
  if (tileCache.has(key)) return tileCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const r = seeded(seed);
  const n = Math.round(size / cell);
  const colVar = Array.from({ length: n }, () => (r() - 0.5) * 16);
  const rowVar = Array.from({ length: n }, () => (r() - 0.5) * 12);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const cx = (x / cell) | 0;
      const cy = (y / cell) | 0;
      const warpOver = ((cx + cy) & 1) === 0;
      const fx = ((x % cell) + 0.5) / cell;
      const fy = ((y % cell) + 0.5) / cell;
      const round = warpOver ? Math.sin(fx * Math.PI) : Math.sin(fy * Math.PI);
      const v = (round - 0.62) * 36 + (warpOver ? colVar[cx % n] : rowVar[cy % n]) + (r() - 0.5) * 11;
      const i = (y * size + x) * 4;
      d[i] = base[0] + v;
      d[i + 1] = base[1] + v;
      d[i + 2] = base[2] + v * 1.04;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  tileCache.set(key, c);
  return c;
}

/** Visual family for a class name (drawing only; never used for decisions). */
export function defectKind(name = '') {
  const n = String(name).toLowerCase();
  if (/hole/.test(n)) return 'hole';
  if (/starch|size/.test(n)) return 'starch';
  if (/stain|oil|water|dirt|spot/.test(n)) return 'stain';
  if (/knot|hair|burl|slub|lint/.test(n)) return 'knot';
  if (/band|density|shade/.test(n)) return 'band';
  if (/warp/.test(n)) return 'warp';
  if (/weft|silk|wire|spandex|pick/.test(n)) return 'weft';
  if (/abrasion|mark|wrinkle|crease|singe/.test(n)) return 'streak';
  return 'float';
}

function blob(ctx, cx, cy, rx, ry, rnd, inner, outer, lobes = 5) {
  for (let i = 0; i < lobes; i += 1) {
    const ox = (rnd() - 0.5) * rx * 0.9;
    const oy = (rnd() - 0.5) * ry * 0.9;
    const k = 0.45 + rnd() * 0.55;
    const g = ctx.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, Math.max(rx, ry) * k);
    g.addColorStop(0, inner);
    g.addColorStop(1, outer);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx + ox, cy + oy, rx * k, ry * k, rnd() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Draws a defect of the given visual kind inside the rectangle (x, y, w, h).
 * Line-like kinds follow the longer side of the rectangle.
 */
export function drawDefect(ctx, kind, x, y, w, h, seed = 1, scale = 1) {
  const rnd = seeded(seed);
  const cx = x + w / 2;
  const cy = y + h / 2;
  const horizontal = w >= h;
  ctx.save();
  switch (kind) {
    case 'stain':
      blob(ctx, cx, cy, w / 2, h / 2, rnd, 'rgba(96, 74, 42, 0.55)', 'rgba(110, 90, 60, 0)', 6);
      blob(ctx, cx, cy, w / 3, h / 3, rnd, 'rgba(70, 52, 28, 0.35)', 'rgba(70, 52, 28, 0)', 3);
      break;
    case 'starch':
      blob(ctx, cx, cy, w / 2, h / 2, rnd, 'rgba(252, 246, 214, 0.85)', 'rgba(240, 232, 200, 0)', 5);
      ctx.strokeStyle = 'rgba(150, 140, 110, 0.35)';
      ctx.lineWidth = 1 * scale;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w * 0.38, h * 0.36, 0.3, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'hole': {
      const rx = w / 2;
      const ry = h / 2;
      ctx.fillStyle = 'rgba(245, 245, 240, 0.7)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#14171d';
      ctx.beginPath();
      const steps = 14;
      for (let i = 0; i <= steps; i += 1) {
        const a = (i / steps) * Math.PI * 2;
        const k = 0.62 + rnd() * 0.22;
        const px = cx + Math.cos(a) * rx * k;
        const py = cy + Math.sin(a) * ry * k;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.fill();
      break;
    }
    case 'knot': {
      const r = Math.max(2 * scale, Math.min(w, h) / 2);
      blob(ctx, cx, cy, r, r, rnd, 'rgba(58, 58, 66, 0.9)', 'rgba(58, 58, 66, 0)', 3);
      ctx.strokeStyle = 'rgba(60, 60, 70, 0.75)';
      ctx.lineWidth = Math.max(1, r * 0.28);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.quadraticCurveTo(cx + r * 1.4, cy - r * 0.6, cx + r * 2.2, cy + r * 0.3);
      ctx.stroke();
      break;
    }
    case 'warp':
    case 'weft': {
      const len = horizontal ? w : h;
      const thick = Math.max(1.2 * scale, Math.min(horizontal ? h : w, 4 * scale));
      ctx.strokeStyle = kind === 'warp' ? 'rgba(52, 54, 64, 0.72)' : 'rgba(70, 72, 84, 0.7)';
      ctx.lineWidth = thick;
      ctx.lineCap = 'round';
      ctx.beginPath();
      const segs = 18;
      for (let i = 0; i <= segs; i += 1) {
        const f = i / segs;
        const wob = Math.sin(f * Math.PI * (2 + rnd())) * thick * 0.6;
        const px = horizontal ? x + f * len : cx + wob;
        const py = horizontal ? cy + wob : y + f * len;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
      break;
    }
    case 'band': {
      const g = horizontal ? ctx.createLinearGradient(0, y, 0, y + h) : ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(40, 44, 56, 0)');
      g.addColorStop(0.5, 'rgba(40, 44, 56, 0.26)');
      g.addColorStop(1, 'rgba(40, 44, 56, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
      break;
    }
    case 'streak': {
      const g = horizontal ? ctx.createLinearGradient(0, y, 0, y + h) : ctx.createLinearGradient(x, 0, x + w, 0);
      g.addColorStop(0, 'rgba(255, 255, 255, 0)');
      g.addColorStop(0.5, 'rgba(255, 255, 255, 0.55)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(90, 92, 104, 0.35)';
      ctx.lineWidth = 1 * scale;
      for (let i = 0; i < 4; i += 1) {
        const o = (rnd() - 0.5) * (horizontal ? h : w) * 0.6;
        ctx.beginPath();
        if (horizontal) {
          ctx.moveTo(x + w * 0.1, cy + o);
          ctx.lineTo(x + w * 0.9, cy + o + (rnd() - 0.5) * 3);
        } else {
          ctx.moveTo(cx + o, y + h * 0.1);
          ctx.lineTo(cx + o + (rnd() - 0.5) * 3, y + h * 0.9);
        }
        ctx.stroke();
      }
      break;
    }
    default: {
      // floats / skips: a cluster of short dashes
      ctx.strokeStyle = 'rgba(64, 66, 78, 0.7)';
      ctx.lineWidth = Math.max(1, 1.6 * scale);
      ctx.lineCap = 'round';
      const count = 7;
      for (let i = 0; i < count; i += 1) {
        const px = x + rnd() * w;
        const py = y + rnd() * h;
        const l = Math.max(4 * scale, Math.min(w, h) * (0.25 + rnd() * 0.3));
        ctx.beginPath();
        ctx.moveTo(px, py);
        if (horizontal) ctx.lineTo(px + l, py);
        else ctx.lineTo(px, py + l);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

/** Soft lighting over a fabric area, like a lit camera field. */
export function lightFabric(ctx, x, y, w, h) {
  const g = ctx.createLinearGradient(x, y, x, y + h);
  g.addColorStop(0, 'rgba(10, 20, 40, 0.28)');
  g.addColorStop(0.45, 'rgba(255, 255, 255, 0.04)');
  g.addColorStop(1, 'rgba(10, 20, 40, 0.32)');
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
  const v = ctx.createRadialGradient(x + w / 2, y + h / 2, Math.min(w, h) * 0.2, x + w / 2, y + h / 2, Math.max(w, h) * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0, 8, 20, 0.35)');
  ctx.fillStyle = v;
  ctx.fillRect(x, y, w, h);
}

/**
 * Offline placeholder for a sample image: fabric with the given defects
 * painted at their boxes. `defects` boxes are in (fullW x fullH) pixels;
 * the canvas is drawn at `scale` of that size.
 */
export function placeholderImage({ fullW = 2446, fullH = 1000, scale = 0.5, seed = 1, defects = [], caption = '' } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(fullW * scale);
  c.height = Math.round(fullH * scale);
  const ctx = c.getContext('2d');
  const tile = fabricTile({ seed: 3 + (seed % 5), base: [196 + (seed % 3) * 6, 199 + (seed % 3) * 5, 204] });
  ctx.fillStyle = ctx.createPattern(tile, 'repeat');
  ctx.fillRect(0, 0, c.width, c.height);
  for (const d of defects) {
    const [x1, y1, x2, y2] = d.box.map((v) => v * scale);
    drawDefect(ctx, defectKind(d.class_name), x1, y1, Math.max(2, x2 - x1), Math.max(2, y2 - y1), hashString(`${seed}-${d.id}`), scale * 2);
  }
  lightFabric(ctx, 0, 0, c.width, c.height);
  if (caption) {
    const f = Math.round(c.width / 40);
    ctx.fillStyle = 'rgba(6, 12, 24, 0.6)';
    ctx.fillRect(0, c.height - f * 2.1, c.width, f * 2.1);
    ctx.fillStyle = '#e8eef8';
    ctx.font = `600 ${f}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText(caption, f, c.height - f * 0.7);
  }
  return c;
}

/** Small illustrative swatch for the defect library. */
export function swatch(kind, w, h, seed) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = ctx.createPattern(fabricTile({ size: 96, cell: 4, seed: 11 }), 'repeat');
  ctx.fillRect(0, 0, w, h);
  const s = h / 60;
  const boxes = {
    hole: [w * 0.42, h * 0.3, h * 0.36, h * 0.4],
    stain: [w * 0.3, h * 0.16, w * 0.38, h * 0.68],
    starch: [w * 0.36, h * 0.22, w * 0.26, h * 0.56],
    knot: [w * 0.44, h * 0.38, h * 0.22, h * 0.22],
    warp: [w * 0.06, h * 0.46, w * 0.88, h * 0.06],
    weft: [w * 0.5, h * 0.04, h * 0.06, h * 0.92],
    band: [0, h * 0.32, w, h * 0.36],
    streak: [w * 0.15, h * 0.38, w * 0.7, h * 0.22],
    float: [w * 0.28, h * 0.2, w * 0.44, h * 0.6],
  }[kind] || [w * 0.3, h * 0.2, w * 0.4, h * 0.6];
  const shift = kind === 'band' || kind === 'warp' ? 0 : (((seed % 41) - 20) / 100) * w;
  drawDefect(ctx, kind, boxes[0] + shift, boxes[1], boxes[2], boxes[3], seed, s);
  lightFabric(ctx, 0, 0, w, h);
  return c;
}
