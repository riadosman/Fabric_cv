// "Defect library": one card per class from /api/health.

import { defectKind, swatch, hashString } from './fabric.js';

// Display grouping only. An optional `group` field on a class overrides it.
// Tests run in order, so "warping-knot" lands with knots, not warp faults.
const GROUPS = [
  { title: 'Stains, spots & marks', test: /stain|oil|water|dirt|starch|spot|abrasion|mark|singe/i },
  { title: 'Holes & knots', test: /hole|knot|hair|burl|slub/i },
  { title: 'Warp faults', test: /warp/i },
  { title: 'Weft & yarn faults', test: /weft|silk|spandex|yarn|pick/i },
  { title: 'Weave & density faults', test: /skip|feet|board|weave|band|density|wrinkle|crease/i },
];

function groupOf(c) {
  if (c.group) return c.group;
  const g = GROUPS.find((x) => x.test.test(c.name));
  return g ? g.title : 'Other defects';
}

function card(c) {
  const a = document.createElement('article');
  a.className = 'defect-card';
  a.style.setProperty('--c', c.color);
  const art = document.createElement('div');
  art.className = 'dc-art';
  art.setAttribute('aria-hidden', 'true');
  const w = 320;
  const h = 120;
  const cv = swatch(defectKind(c.name), w, h, hashString(c.name));
  art.append(cv);
  const head = document.createElement('div');
  head.className = 'dc-head';
  const chip = document.createElement('span');
  chip.className = 'chip';
  chip.setAttribute('aria-hidden', 'true');
  const id = document.createElement('span');
  id.className = 'dc-id';
  id.textContent = `Class ${String(c.id).padStart(2, '0')}`;
  head.append(chip, id);
  const h3 = document.createElement('h4');
  h3.textContent = c.label;
  const p = document.createElement('p');
  p.textContent = c.description || 'No description available.';
  a.append(art, head, h3, p);
  return a;
}

export function initLibrary({ classes }) {
  const root = document.getElementById('library-grid');
  const count = document.getElementById('library-count');
  if (!root) return;
  const list = classes.list;
  if (!list.length) {
    root.innerHTML = '<p class="muted">The defect library is unavailable right now.</p>';
    return;
  }
  if (count) count.textContent = String(list.length);

  const groups = new Map();
  for (const c of list) {
    const g = groupOf(c);
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(c);
  }
  const order = [...GROUPS.map((g) => g.title), 'Other defects'];
  const names = [...groups.keys()].sort((a, b) => {
    const ia = order.indexOf(a);
    const ib = order.indexOf(b);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  const frag = document.createDocumentFragment();
  if (names.length < 2) {
    const wrap = document.createElement('div');
    wrap.className = 'lib-cards';
    list.forEach((c) => wrap.append(card(c)));
    frag.append(wrap);
  } else {
    for (const name of names) {
      const section = document.createElement('div');
      section.className = 'lib-group';
      const title = document.createElement('h3');
      title.className = 'lib-group-title';
      title.textContent = name;
      const n = document.createElement('span');
      n.className = 'pill';
      n.textContent = String(groups.get(name).length);
      title.append(' ', n);
      const wrap = document.createElement('div');
      wrap.className = 'lib-cards';
      groups.get(name).forEach((c) => wrap.append(card(c)));
      section.append(title, wrap);
      frag.append(section);
    }
  }
  root.replaceChildren(frag);
}
