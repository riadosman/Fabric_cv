// Defect class index built from /api/health `classes`.

// tab20 order, same as the model's own visualiser; used only when a class
// arrives without a colour.
const FALLBACK_COLORS = [
  '#1f77b4', '#ff7f0e', '#2ca02c', '#d62728', '#9467bd', '#8c564b', '#e377c2', '#7f7f7f', '#bcbd22', '#17becf',
  '#aec7e8', '#ffbb78', '#98df8a', '#ff9896', '#c5b0d5', '#c49c94', '#f7b6d2', '#c7c7c7', '#dbdb8d', '#9edae5',
];

/** "broken-warp" / "broken_warp" -> "Broken warp". Already-pretty names are kept. */
export function prettyName(name) {
  const s = String(name ?? '').trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!s) return 'Unknown defect';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function isHex(c) {
  return typeof c === 'string' && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(c.trim());
}

export function hexToRgb(hex) {
  let h = String(hex).replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Black or white text, whichever reads better on the given colour. */
export function inkFor(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.22 ? '#06101c' : '#ffffff';
}

export function buildClassIndex(list) {
  const byId = new Map();
  (Array.isArray(list) ? list : []).forEach((c, i) => {
    if (!c || c.id === undefined || c.id === null) return;
    const id = Number(c.id);
    byId.set(id, {
      id,
      name: String(c.name ?? `class ${id}`),
      label: prettyName(c.name ?? `class ${id}`),
      color: isHex(c.color) ? c.color.trim() : FALLBACK_COLORS[(id - 1 + FALLBACK_COLORS.length) % FALLBACK_COLORS.length] || FALLBACK_COLORS[i % 20],
      description: c.description ? String(c.description) : '',
      group: c.group ? String(c.group) : '',
    });
  });

  const colorFor = (id, name) => {
    const c = byId.get(Number(id));
    if (c) return c.color;
    const n = Number(id);
    if (Number.isFinite(n)) return FALLBACK_COLORS[(((n - 1) % 20) + 20) % 20];
    return FALLBACK_COLORS[String(name ?? '').length % 20];
  };
  const labelFor = (id, name) => {
    const c = byId.get(Number(id));
    return c ? c.label : prettyName(name);
  };
  return { byId, list: [...byId.values()].sort((a, b) => a.id - b.id), colorFor, labelFor };
}
