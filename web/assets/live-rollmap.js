// 2D roll map for the live page: the whole roll laid out horizontally
// (length in metres on x, fabric width on y), revealed as it is inspected.

import { defectPoints, metresAt } from './grading.js';

const MIN_PX_PER_M = 18; // below this the map scrolls sideways inside its card
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const fmt = (v, d = 1) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '—');

function niceStep(length, maxTicks) {
  const steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 500];
  return steps.find((s) => length / s <= maxTicks) || Math.ceil(length / maxTicks);
}

export function createRollMap({ root, classes, onSeek }) {
  const scroll = root.querySelector('.rm2-scroll');
  const inner = root.querySelector('.rm2-inner');
  const track = root.querySelector('.rm2-track');
  const cover = root.querySelector('.rm2-cover');
  const beam = root.querySelector('.rm2-beam');
  const beamLabel = root.querySelector('.rm2-beam-label');
  const layer = root.querySelector('.rm2-markers');
  const ticks = root.querySelector('.rm2-ticks');
  const tip = root.querySelector('.rm2-tip');
  const meta = root.querySelector('.rm2-meta');

  let tl = null;
  let markers = [];
  let selectedId = null;
  let userScrollAt = 0;
  let lastFrac = 0;

  const markUser = () => {
    userScrollAt = performance.now();
  };
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((t) => scroll.addEventListener(t, markUser, { passive: true }));

  function metreOf(d) {
    return Number.isFinite(Number(d.metre)) ? Number(d.metre) : metresAt(d.t, tl);
  }

  function layout() {
    if (!tl) return;
    const minW = Math.ceil(tl.roll_length_m * MIN_PX_PER_M);
    inner.style.width = `max(100%, ${minW}px)`;
    const W = track.clientWidth;
    const H = track.clientHeight;
    if (!W || !H) return;
    const kx = W / (tl.roll_length_m * 1000); // px per mm along the roll
    const ky = H / ((tl.width_m || 1.6) * 1000); // px per mm across the width
    markers.forEach(({ el, d }) => {
      let w;
      let h;
      if (Number.isFinite(Number(d.h_mm)) && Number.isFinite(Number(d.w_mm))) {
        w = clamp(Number(d.h_mm) * kx, 8, 56);
        h = clamp(Number(d.w_mm) * ky, 8, H);
      } else {
        w = h = 8 + Math.min(4, defectPoints(d)) * 3; // fallback: size by points
      }
      el.style.width = `${w}px`;
      el.style.height = `${h}px`;
    });
  }

  function hideTip() {
    tip.hidden = true;
  }

  function showTip(el, d) {
    const name = classes.labelFor(d.class_id, d.class_name);
    tip.replaceChildren();
    if (d.crop) {
      const img = document.createElement('img');
      img.src = d.crop;
      img.alt = '';
      img.width = 160;
      img.height = 100;
      tip.append(img);
    }
    const value = document.createElement('strong');
    value.textContent = `${fmt(metreOf(d))} m · ${defectPoints(d)} pt${defectPoints(d) === 1 ? '' : 's'}`;
    const label = document.createElement('span');
    label.className = 'rm2-tip-name';
    const key = document.createElement('i');
    key.style.background = classes.colorFor(d.class_id, d.class_name);
    label.append(key, name);
    const rows = [
      `${Math.round((Number(d.score) || 0) * 100)}% confidence`,
      Number.isFinite(Number(d.x_m)) ? `${fmt(d.x_m, 2)} m from the edge` : null,
      Number.isFinite(Number(d.w_mm)) && Number.isFinite(Number(d.h_mm))
        ? `${fmt(d.w_mm, 0)} × ${fmt(d.h_mm, 0)} mm (across × along)`
        : Number.isFinite(Number(d.length_mm))
          ? `${fmt(d.length_mm)} mm long`
          : null,
      d.frame ? `camera frame ${d.frame}` : null,
    ].filter(Boolean);
    const list = document.createElement('span');
    list.className = 'rm2-tip-rows';
    list.textContent = rows.join(' · ');
    tip.append(value, label, list);
    tip.hidden = false;
    const card = root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const tw = tip.offsetWidth;
    const th = tip.offsetHeight;
    let x = r.left - card.left + r.width / 2 - tw / 2;
    x = clamp(x, 8, card.width - tw - 8);
    let y = r.top - card.top - th - 10;
    if (y < 8) y = r.bottom - card.top + 10;
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  function setTimeline(timeline) {
    tl = timeline;
    selectedId = null;
    hideTip();
    const width = tl.width_m || 1;
    markers = tl.defects.map((d) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'rm2-marker';
      el.hidden = true;
      el.dataset.id = String(d.id);
      el.style.left = `${clamp((metreOf(d) / tl.roll_length_m) * 100, 0, 100)}%`;
      el.style.top = `${clamp((Number.isFinite(Number(d.x_m)) ? Number(d.x_m) / width : 0.5) * 100, 3, 97)}%`;
      el.style.setProperty('--c', classes.colorFor(d.class_id, d.class_name));
      const name = classes.labelFor(d.class_id, d.class_name);
      el.setAttribute('aria-label', `${name} at ${fmt(metreOf(d))} metres, ${defectPoints(d)} points. Jump to this defect.`);
      el.addEventListener('pointerenter', () => showTip(el, d));
      el.addEventListener('pointerleave', hideTip);
      el.addEventListener('focus', () => showTip(el, d));
      el.addEventListener('blur', hideTip);
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        onSeek(d);
      });
      return { el, d };
    });
    layer.replaceChildren(...markers.map((m) => m.el));

    const step = niceStep(tl.roll_length_m, Math.max(4, Math.floor(Math.max(scroll.clientWidth, tl.roll_length_m * MIN_PX_PER_M) / 90)));
    const list = [];
    for (let m = 0; m <= tl.roll_length_m + 1e-6; m += step) list.push(m);
    ticks.replaceChildren(
      ...list.map((m) => {
        const s = document.createElement('span');
        s.style.left = `${(m / tl.roll_length_m) * 100}%`;
        s.textContent = `${Number.isInteger(m) ? m : m.toFixed(1)} m`;
        return s;
      }),
    );
    if (meta) meta.textContent = `${fmt(tl.roll_length_m)} m × ${tl.width_m ? fmt(tl.width_m, 2) : '?'} m · marker size = defect size (enlarged to stay visible)`;
    scroll.scrollLeft = 0;
    layout();
  }

  function update(state, { playing = false, reduced = false } = {}) {
    if (!tl) return;
    const frac = tl.roll_length_m > 0 ? clamp(state.metres / tl.roll_length_m, 0, 1) : 0;
    const pct = `${frac * 100}%`;
    beam.style.left = pct;
    cover.style.left = pct;
    beamLabel.textContent = `${fmt(state.metres)} m`;
    // keep the label inside the map at both ends of the roll
    beamLabel.style.transform = frac > 0.96 ? 'translateX(-100%)' : frac < 0.04 ? 'translateX(0)' : 'translateX(-50%)';
    beamLabel.style.left = frac > 0.96 ? '100%' : frac < 0.04 ? '0' : '50%';
    markers.forEach((m, i) => {
      const show = i < state.count;
      if (m.el.hidden === show) {
        m.el.hidden = !show;
        if (show && playing && !reduced) m.el.classList.add('is-new');
      }
    });
    // keep the beam in view while playing, unless the viewer is scrolling the map
    if (playing && scroll.scrollWidth > scroll.clientWidth + 4 && performance.now() - userScrollAt > 3000) {
      const x = frac * inner.clientWidth;
      if (x < scroll.scrollLeft + 40 || x > scroll.scrollLeft + scroll.clientWidth * 0.75) {
        scroll.scrollTo({ left: Math.max(0, x - scroll.clientWidth * 0.35), behavior: reduced ? 'auto' : 'smooth' });
      }
    }
    lastFrac = frac;
  }

  function select(id) {
    selectedId = id;
    markers.forEach((m) => m.el.classList.toggle('is-selected', m.el.dataset.id === String(id)));
    if (id === null) return;
    const m = markers.find((x) => x.el.dataset.id === String(id));
    if (m && scroll.scrollWidth > scroll.clientWidth + 4) {
      const x = (parseFloat(m.el.style.left) / 100) * inner.clientWidth;
      if (x < scroll.scrollLeft || x > scroll.scrollLeft + scroll.clientWidth) {
        userScrollAt = performance.now();
        scroll.scrollTo({ left: Math.max(0, x - scroll.clientWidth / 2) });
      }
    }
  }

  track.addEventListener('click', (e) => {
    if (!tl) return;
    const r = track.getBoundingClientRect();
    const frac = clamp((e.clientX - r.left) / r.width, 0, 1);
    onSeek(null, frac * tl.roll_length_m);
  });
  layer.addEventListener('animationend', (e) => e.target.classList.remove('is-new'));
  scroll.addEventListener('scroll', hideTip, { passive: true });
  if ('ResizeObserver' in window) new ResizeObserver(() => layout()).observe(track);

  return { setTimeline, update, select, get selectedId() { return selectedId; }, get frac() { return lastFrac; } };
}
