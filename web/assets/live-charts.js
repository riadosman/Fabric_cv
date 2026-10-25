// Live page charts: class breakdown (bars) and points/100 yd2 vs metres (line).
// One series each, so no legend box; the titles name what is plotted.
// Bars use one series colour; the class swatch beside each label only links
// the row to the class colour used on the roll map and in the feed.

import { stateAt, timeAtMetre, defectPoints } from './grading.js';

const SVG = 'http://www.w3.org/2000/svg';
const el = (tag, attrs = {}) => {
  const n = document.createElementNS(SVG, tag);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
  return n;
};
const fmt = (v, d = 1) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '—');

// ------------------------------------------------------------ class bars --
export function createClassBars({ root, table, classes }) {
  const list = root.querySelector('.cb-list');
  const empty = root.querySelector('.cb-empty');
  const tip = root.querySelector('.chart-tip');

  function update(seen) {
    const by = new Map();
    for (const d of seen) {
      const key = d.class_id ?? d.class_name;
      const row = by.get(key) || { key, d, count: 0, points: 0 };
      row.count += 1;
      row.points += defectPoints(d);
      by.set(key, row);
    }
    const rows = [...by.values()].sort((a, b) => b.count - a.count || b.points - a.points || String(a.key).localeCompare(String(b.key)));
    const max = rows.length ? rows[0].count : 1;
    empty.hidden = rows.length > 0;
    list.replaceChildren(
      ...rows.map((r) => {
        const name = classes.labelFor(r.d.class_id, r.d.class_name);
        const li = document.createElement('li');
        li.className = 'cb-row';
        li.tabIndex = 0;
        li.setAttribute('aria-label', `${name}: ${r.count} ${r.count === 1 ? 'defect' : 'defects'}, ${r.points} points`);
        const label = document.createElement('span');
        label.className = 'cb-label';
        const sw = document.createElement('i');
        sw.style.background = classes.colorFor(r.d.class_id, r.d.class_name);
        label.append(sw, name);
        const bar = document.createElement('span');
        bar.className = 'cb-bar';
        const fill = document.createElement('span');
        fill.style.width = `calc((100% - 40px) * ${(r.count / max).toFixed(4)})`;
        const val = document.createElement('span');
        val.className = 'cb-val';
        val.textContent = String(r.count);
        bar.append(fill, val);
        li.append(label, bar);
        const show = () => {
          tip.replaceChildren();
          const v = document.createElement('strong');
          v.textContent = `${r.count} ${r.count === 1 ? 'defect' : 'defects'} · ${r.points} pts`;
          const s = document.createElement('span');
          s.textContent = name;
          tip.append(v, s);
          tip.hidden = false;
          const c = root.getBoundingClientRect();
          const b = fill.getBoundingClientRect();
          tip.style.transform = `translate(${Math.round(Math.min(b.right - c.left + 8, c.width - tip.offsetWidth - 8))}px, ${Math.round(b.top - c.top - tip.offsetHeight / 2 + b.height / 2)}px)`;
        };
        const hide = () => {
          tip.hidden = true;
        };
        li.addEventListener('pointerenter', show);
        li.addEventListener('pointerleave', hide);
        li.addEventListener('focus', show);
        li.addEventListener('blur', hide);
        return li;
      }),
    );
    if (table) {
      table.replaceChildren(
        ...rows.map((r) => {
          const tr = document.createElement('tr');
          [classes.labelFor(r.d.class_id, r.d.class_name), String(r.count), String(r.points)].forEach((t) => {
            const td = document.createElement('td');
            td.textContent = t;
            tr.append(td);
          });
          return tr;
        }),
      );
    }
  }
  return { update };
}

// ----------------------------------------------------------- trend chart --
function niceMax(v) {
  const steps = [10, 20, 25, 40, 50, 60, 80, 100, 120, 150, 200, 250, 300, 400, 500, 1000];
  return steps.find((s) => s >= v) || Math.ceil(v / 100) * 100;
}

/**
 * Samples of points/100 yd2 as the roll is inspected, taken on the same
 * time-based state as the KPI tiles (plus both sides of every defect, so the
 * jumps are exact). Starts at rules.min_grading_m, like the grade.
 */
export function trendSamples(tl) {
  const t0 = timeAtMetre(tl.rules.min_grading_m, tl);
  const n = 400;
  const ts = new Set();
  for (let i = 0; i <= n; i += 1) ts.add(t0 + ((tl.duration_s - t0) * i) / n);
  for (const d of tl.defects) {
    if (d.t >= t0 && d.t <= tl.duration_s) {
      ts.add(Math.max(t0, d.t - 1e-3));
      ts.add(d.t);
    }
  }
  return [...ts]
    .sort((a, b) => a - b)
    .map((t) => {
      const st = stateAt(t, tl);
      return { t, m: st.metres, v: st.ppu ?? 0, grade: st.grade };
    })
    .filter((p) => p.m >= tl.rules.min_grading_m - 1e-9);
}

export function createTrendChart({ root }) {
  const host = root.querySelector('.tc-plot');
  const empty = root.querySelector('.tc-empty');
  const tip = root.querySelector('.chart-tip');
  const H = 230;
  const M = { l: 40, r: 64, t: 14, b: 28 };
  let tl = null;
  let samples = [];
  let yMax = 60;
  let W = 600;
  let upto = 0;
  let svg;
  let line;
  let area;
  let dot;
  let endLabel;
  let cross;
  let crossDot;

  const x = (m) => M.l + (m / tl.roll_length_m) * (W - M.l - M.r);
  const y = (v) => M.t + (1 - Math.min(v, yMax) / yMax) * (H - M.t - M.b);

  function build() {
    if (!tl) return;
    W = Math.max(280, host.clientWidth || 600);
    svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Points per 100 square yards against metres inspected, with the grade A and grade B limits' });
    const { grade_a_max: a, grade_b_max: b } = tl.rules;
    // status zones: faint washes, labelled in text at the right edge
    const zones = [
      [0, a, 'zone-a', 'A'],
      [a, b, 'zone-b', 'B'],
      [b, yMax, 'zone-r', 'Reject'],
    ];
    for (const [lo, hi, cls, label] of zones) {
      if (lo >= yMax) continue;
      const top = y(Math.min(hi, yMax));
      const h = y(lo) - top;
      svg.append(el('rect', { x: M.l, y: top, width: W - M.l - M.r, height: h, class: cls }));
      if (h < 14) continue; // too thin to label without colliding; the reference lines carry it
      const t = el('text', { x: W - M.r + 8, y: top + h / 2 + 4, class: 'tc-zone' });
      t.textContent = label;
      svg.append(t);
    }
    // grid + y ticks (solid hairlines)
    const step = yMax / 4;
    for (let v = 0; v <= yMax + 1e-6; v += step) {
      svg.append(el('line', { x1: M.l, x2: W - M.r, y1: y(v), y2: y(v), class: 'tc-grid' }));
      const t = el('text', { x: M.l - 8, y: y(v) + 4, class: 'tc-tick', 'text-anchor': 'end' });
      t.textContent = String(Math.round(v));
      svg.append(t);
    }
    // x ticks
    const xs = [0.5, 1, 2, 5, 10, 20, 25, 50, 100].find((s) => tl.roll_length_m / s <= Math.max(3, Math.floor(W / 90))) || 10;
    for (let m = 0; m <= tl.roll_length_m + 1e-6; m += xs) {
      const t = el('text', { x: x(m), y: H - 8, class: 'tc-tick', 'text-anchor': m === 0 ? 'start' : 'middle' });
      t.textContent = `${Number.isInteger(m) ? m : m.toFixed(1)} m`;
      svg.append(t);
    }
    // reference lines for the limits (dashed = threshold, not grid)
    const close = y(a) - y(b) < 16; // limits close together at this scale
    for (const [v, label, below] of [
      [a, `A ≤ ${a}`, close],
      [b, `B ≤ ${b}`, false],
    ]) {
      if (v > yMax) continue;
      svg.append(el('line', { x1: M.l, x2: W - M.r, y1: y(v), y2: y(v), class: 'tc-ref' }));
      const t = el('text', { x: M.l + 6, y: below ? y(v) + 13 : y(v) - 5, class: 'tc-ref-label' });
      t.textContent = label;
      svg.append(t);
    }
    area = el('path', { class: 'tc-area' });
    line = el('path', { class: 'tc-line' });
    cross = el('line', { y1: M.t, y2: H - M.b, class: 'tc-cross', visibility: 'hidden' });
    crossDot = el('circle', { r: 4, class: 'tc-dot', visibility: 'hidden' });
    dot = el('circle', { r: 4, class: 'tc-dot' });
    endLabel = el('text', { class: 'tc-end', 'text-anchor': 'start' });
    svg.append(area, line, cross, crossDot, dot, endLabel);
    host.replaceChildren(svg);
    render(upto, true);
  }

  function setTimeline(timeline) {
    tl = timeline;
    samples = trendSamples(tl);
    const peak = samples.reduce((m, s) => Math.max(m, s.v), 0);
    yMax = niceMax(Math.max(tl.rules.grade_b_max * 1.4, peak * 1.08));
    upto = 0;
    build();
  }

  function visibleSamples(m) {
    const out = [];
    for (const s of samples) {
      if (s.m > m) break;
      out.push(s);
    }
    return out;
  }

  let lastDrawn = -1;
  function render(metres, force = false) {
    if (!tl || !svg) return;
    upto = metres;
    if (!force && Math.abs(metres - lastDrawn) < tl.roll_length_m / 800) return;
    lastDrawn = metres;
    const pts = visibleSamples(metres);
    const started = pts.length > 0;
    empty.hidden = started;
    empty.textContent = `The trend starts once ${fmt(tl.rules.min_grading_m)} m are inspected.`;
    if (!started) {
      line.setAttribute('d', '');
      area.setAttribute('d', '');
      dot.setAttribute('visibility', 'hidden');
      endLabel.textContent = '';
      return;
    }
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(p.m).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    line.setAttribute('d', d);
    area.setAttribute('d', `${d}L${x(pts[pts.length - 1].m).toFixed(1)},${y(0)}L${x(pts[0].m).toFixed(1)},${y(0)}Z`);
    const last = pts[pts.length - 1];
    dot.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(last.m));
    dot.setAttribute('cy', y(last.v));
    endLabel.setAttribute('x', Math.min(x(last.m) + 8, W - M.r - 30));
    endLabel.setAttribute('y', Math.max(M.t + 10, y(last.v) - 8));
    endLabel.textContent = last.v > yMax ? `${fmt(last.v)} ↑` : fmt(last.v);
  }

  // crosshair: snaps to the nearest inspected sample
  host.addEventListener('pointermove', (e) => {
    if (!tl || !svg) return;
    const r = svg.getBoundingClientRect();
    const mx = ((e.clientX - r.left) / r.width) * W;
    const pts = visibleSamples(upto);
    if (!pts.length) return;
    const m = ((mx - M.l) / (W - M.l - M.r)) * tl.roll_length_m;
    let best = pts[0];
    for (const p of pts) if (Math.abs(p.m - m) < Math.abs(best.m - m)) best = p;
    cross.setAttribute('x1', x(best.m));
    cross.setAttribute('x2', x(best.m));
    cross.setAttribute('visibility', 'visible');
    crossDot.setAttribute('cx', x(best.m));
    crossDot.setAttribute('cy', y(best.v));
    crossDot.setAttribute('visibility', 'visible');
    tip.replaceChildren();
    const v = document.createElement('strong');
    v.textContent = `${fmt(best.v)} pts/100 yd²`;
    const s = document.createElement('span');
    s.textContent = `at ${fmt(best.m)} m · grade ${best.grade || '—'}`;
    tip.append(v, s);
    tip.hidden = false;
    const c = root.getBoundingClientRect();
    const px = r.left - c.left + (x(best.m) / W) * r.width;
    const left = px + 12 + tip.offsetWidth > c.width - 8 ? px - tip.offsetWidth - 12 : px + 12;
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(r.top - c.top + 8)}px)`;
  });
  host.addEventListener('pointerleave', () => {
    tip.hidden = true;
    if (cross) cross.setAttribute('visibility', 'hidden');
    if (crossDot) crossDot.setAttribute('visibility', 'hidden');
  });

  if ('ResizeObserver' in window) {
    let lastW = 0;
    new ResizeObserver(() => {
      const w = host.clientWidth;
      if (Math.abs(w - lastW) > 4) {
        lastW = w;
        build();
      }
    }).observe(host);
  }

  return { setTimeline, render };
}
