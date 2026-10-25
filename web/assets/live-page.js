// Full "live view" page (live.html): control-room layout around one showcase
// video and its inspection timeline. Reuses api.js, grading.js, classes.js.

import { BRAND_NAME } from './config.js';
import * as api from './api.js';
import { buildClassIndex } from './classes.js';
import { normalizeTimeline, stateAt, metresAt, timeAtMetre, defectPoints, buildRollReportCsv } from './grading.js';
import { SimPlayer } from './sim-player.js';
import { applyBrand, setYear, showMockBadge } from './ui.js';
import { createRollMap } from './live-rollmap.js';
import { createClassBars, createTrendChart } from './live-charts.js';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const SHIFT_START_S = 6 * 3600; // simulated shift starts 06:00:00
const SEEK_STEP_S = 5;
const MAX_TOASTS = 3;
const TOAST_MS = 6500;

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 1) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '—');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const mmss = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const clock = (sec) => {
  const s = Math.floor(SHIFT_START_S + Math.max(0, Number(sec) || 0)) % 86400;
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((v) => String(v).padStart(2, '0')).join(':');
};
const gradeKey = (g) => (g === 'A' ? 'a' : g === 'B' ? 'b' : g === 'Reject' ? 'reject' : 'pending');

const el = {
  live: $('lv-live'),
  liveText: $('lv-live-text'),
  speed: $('lv-speed'),
  frame: $('lv-frame'),
  frameWrap: $('lv-frame-wrap'),
  clock: $('lv-clock'),
  title: $('lv-title'),
  desc: $('lv-desc'),
  player: $('lv-player'),
  stage: $('lv-stage'),
  video: $('lv-video'),
  canvas: $('lv-sim'),
  overlay: $('lv-overlay'),
  note: $('lv-note'),
  play: $('lv-play'),
  restart: $('lv-restart'),
  scrub: $('lv-scrub'),
  time: $('lv-time'),
  speeds: [...document.querySelectorAll('.lv-rate button')],
  fs: $('lv-fullscreen'),
  cards: $('lv-cards'),
  kMetres: $('k-metres'),
  kMetresOf: $('k-metres-of'),
  kDefects: $('k-defects'),
  kMajor: $('k-major'),
  kPoints: $('k-points'),
  kPointsSub: $('k-points-sub'),
  kPpu: $('k-ppu'),
  gauge: $('k-gauge'),
  kGradeTile: $('k-grade-tile'),
  kGrade: $('k-grade'),
  kGradeNote: $('k-grade-note'),
  kRate: $('k-rate'),
  kRateSub: $('k-rate-sub'),
  rules: $('lv-rules'),
  feed: $('lv-feed'),
  feedEmpty: $('lv-feed-empty'),
  feedCount: $('lv-feed-count'),
  csv: $('lv-csv'),
  toasts: $('lv-toasts'),
  announce: $('lv-announce'),
  assumptions: $('lv-assumptions'),
};

let classes = buildClassIndex([]);
let videos = []; // { v, tl, error }
let current = null; // { item, media, kind, mediaAbort, abort }
let selectToken = 0;
let feedItems = [];
let lastCount = -1;
let lastGrade;
let lastT = 0;
let seekGuard = true;
let raf = 0;
let scrubbing = false;
let selectedId = null;
let selectTimer = 0;
let rollMap;
let classBars;
let trend;

// ---------------------------------------------------------------- helpers --
function metreOf(d, tl) {
  return Number.isFinite(Number(d.metre)) ? Number(d.metre) : metresAt(d.t, tl);
}
function isMajor(d, tl) {
  return defectPoints(d) >= tl.rules.alert_min_points || /hole/i.test(String(d.class_name || ''));
}
function durationOf(item) {
  const fromIndex = Number(item.v.duration_s);
  if (Number.isFinite(fromIndex) && fromIndex > 0) return fromIndex;
  return item.tl ? item.tl.duration_s : 0;
}
function finalGrade(tl) {
  if (tl.summary && tl.summary.grade) return String(tl.summary.grade);
  return stateAt(tl.duration_s, tl, { final: true }).grade || '—';
}
function showOverlay(text, kind = 'loading') {
  el.overlay.hidden = false;
  el.overlay.dataset.kind = kind;
  el.overlay.querySelector('.po-text').textContent = text;
}
const hideOverlay = () => {
  el.overlay.hidden = true;
};
function setNote(text) {
  el.note.hidden = !text;
  el.note.textContent = text || '';
}
function setControls(on) {
  [el.play, el.restart, el.scrub, el.csv, el.fs, ...el.speeds].forEach((b) => {
    b.disabled = !on;
  });
}
function setStageAspect(w, h) {
  if (w > 0 && h > 0) {
    el.stage.style.aspectRatio = `${w} / ${h}`;
    el.player.style.setProperty('--ar', String(w / h));
  } else {
    el.stage.style.removeProperty('aspect-ratio');
    el.player.style.removeProperty('--ar');
  }
}
const duration = () => {
  if (!current || !current.media) return 0;
  const d = current.media.duration;
  return Number.isFinite(d) && d > 0 ? d : current.item.tl.duration_s;
};

// ----------------------------------------------------------------- chooser --
function renderCards(activeId) {
  el.cards.replaceChildren(
    ...videos.map((item) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'lv-card';
      b.setAttribute('aria-pressed', String(item.v.id === activeId));
      b.disabled = !item.tl;
      const top = document.createElement('span');
      top.className = 'lv-card-top';
      const dur = document.createElement('span');
      dur.className = 'lv-card-dur';
      dur.textContent = durationOf(item) ? mmss(durationOf(item)) : '—';
      const badge = document.createElement('span');
      const g = item.tl ? finalGrade(item.tl) : '—';
      badge.className = 'grade-badge';
      badge.dataset.grade = gradeKey(g);
      badge.textContent = item.tl ? `Final ${g}` : 'Unavailable';
      top.append(dur, badge);
      const title = document.createElement('span');
      title.className = 'lv-card-title';
      title.textContent = item.v.title || item.v.id;
      const desc = document.createElement('span');
      desc.className = 'lv-card-desc';
      const text = item.v.description || (item.tl && item.tl.description) || '';
      desc.textContent = text || (item.tl ? `${fmt(item.tl.roll_length_m)} m roll · ${plural(item.tl.defects.length, 'defect')}` : 'The timeline for this recording could not be loaded.');
      const facts = document.createElement('span');
      facts.className = 'lv-card-facts';
      facts.textContent = item.tl
        ? `${fmt(item.tl.roll_length_m)} m · ${item.tl.speed_m_min ? `${fmt(item.tl.speed_m_min, 0)} m/min` : 'speed n/a'} · ${plural(item.tl.defects.length, 'defect')}`
        : '';
      b.append(top, title, desc, facts);
      b.setAttribute('aria-label', `${item.v.title || item.v.id}, ${mmss(durationOf(item))}, final grade ${g}`);
      b.addEventListener('click', () => select(item.v.id, { userAction: true }));
      return b;
    }),
  );
}

// ------------------------------------------------------------------ media --
function teardown() {
  cancelAnimationFrame(raf);
  if (!current) return;
  current.abort.abort();
  if (current.mediaAbort) current.mediaAbort.abort();
  if (current.media) {
    try {
      current.media.pause();
    } catch {
      /* ignore */
    }
    if (current.kind === 'sim') current.media.destroy();
  }
  el.video.pause();
  el.video.removeAttribute('src');
  el.video.removeAttribute('poster');
  el.video.load();
  current = null;
}

function bindMedia(media, kind) {
  if (current.mediaAbort) current.mediaAbort.abort();
  current.mediaAbort = new AbortController();
  const { signal } = current.mediaAbort;
  current.media = media;
  current.kind = kind;
  const on = (type, fn) => media.addEventListener(type, fn, { signal });
  on('loadedmetadata', () => {
    el.scrub.max = String(duration());
    update();
    hideOverlay();
  });
  on('play', () => {
    setPlaying(true);
    loop();
  });
  on('pause', () => {
    setPlaying(false);
    update();
  });
  on('ended', () => {
    setPlaying(false);
    update();
  });
  on('seeking', () => {
    seekGuard = true;
  });
  on('seeked', () => {
    seekGuard = true;
    update();
  });
  on('timeupdate', () => {
    if (media.paused) update();
  });
  const rate = Number(document.querySelector('.lv-rate button[aria-pressed="true"]')?.dataset.rate || 1);
  media.playbackRate = rate;
  setControls(true);
  el.scrub.max = String(duration());
  seekGuard = true;
  update();
  if (!reduced) {
    const p = media.play();
    if (p && p.catch) p.catch(() => setPlaying(false));
  }
}

function attachVideo() {
  const { v } = current.item;
  el.canvas.hidden = true;
  el.video.hidden = false;
  if (v.poster) el.video.poster = v.poster;
  showOverlay('Loading video…');
  const token = selectToken;
  const { signal } = current.abort;
  el.video.addEventListener(
    'loadedmetadata',
    () => {
      if (token === selectToken) setStageAspect(el.video.videoWidth, el.video.videoHeight);
    },
    { signal },
  );
  el.video.addEventListener(
    'error',
    () => {
      if (token !== selectToken || !current || current.media !== el.video) return;
      console.warn(`[demo] Video ${v.src} could not be loaded; using the canvas simulation.`);
      attachSim('The video file is not available, so this is the built-in line simulation driven by the same inspection timeline.');
    },
    { once: true, signal },
  );
  el.video.src = v.src;
  el.video.load();
  bindMedia(el.video, 'video');
}

function attachSim(note) {
  if (current.mediaAbort) current.mediaAbort.abort();
  el.video.pause();
  el.video.removeAttribute('src');
  el.video.load();
  el.video.hidden = true;
  setStageAspect(0, 0);
  el.canvas.hidden = false;
  const sim = new SimPlayer(el.canvas, current.item.tl, { colorFor: classes.colorFor, labelFor: classes.labelFor });
  hideOverlay();
  setNote(note);
  bindMedia(sim, 'sim');
}

function select(id, { userAction = false } = {}) {
  const item = videos.find((x) => x.v.id === id && x.tl) || videos.find((x) => x.tl);
  if (!item) return;
  teardown();
  selectToken += 1;
  current = { item, media: null, kind: null, mediaAbort: null, abort: new AbortController() };
  const { tl, v } = item;
  lastCount = -1;
  lastGrade = undefined;
  lastT = 0;
  seekGuard = true;
  selectedId = null;
  el.toasts.replaceChildren();
  setNote('');
  setControls(false);
  renderCards(v.id);

  el.title.textContent = v.title || v.id;
  el.desc.textContent = v.description || tl.description || '';
  el.desc.hidden = !el.desc.textContent;
  el.speed.textContent = tl.speed_m_min ? `${fmt(tl.speed_m_min, 0)} m/min` : '—';
  el.frameWrap.hidden = !tl.frame_m;
  el.kMetresOf.textContent = `of ${fmt(tl.roll_length_m)} m roll`;
  const { grade_a_max: a, grade_b_max: b, min_grading_m: mg, alert_min_points: am } = tl.rules;
  el.rules.textContent = `Grade A ≤ ${a} · B ≤ ${b} · Reject > ${b} points per 100 yd² ${tl.rulesFromTimeline ? '(limits set for this roll)' : '(default limits)'}. Grading starts after ${fmt(mg)} m. Alerts for defects of ${am}+ points and for holes.`;
  el.gauge.style.setProperty('--mark-a', `${(a / (b * 1.5)) * 100}%`);
  el.gauge.style.setProperty('--mark-b', `${(b / (b * 1.5)) * 100}%`);
  el.assumptions.textContent = [
    tl.speed_m_min ? `Simulated line speed ${fmt(tl.speed_m_min, 0)} m/min` : 'Simulated line speed',
    tl.mm_per_px ? `assumed ${fmt(tl.mm_per_px)} mm per pixel` : null,
    tl.frame_m ? `${fmt(tl.frame_m)} m of fabric per camera frame` : null,
    'fabric width ' + (tl.width_m ? `${fmt(tl.width_m, 2)} m` : 'n/a'),
  ]
    .filter(Boolean)
    .join(' · ');

  buildFeed(tl);
  rollMap.setTimeline(tl);
  trend.setTimeline(tl);
  classBars.update([]);

  const url = new URL(window.location.href);
  url.searchParams.set('v', v.id);
  window.history.replaceState(null, '', url);
  document.title = `${BRAND_NAME} · Live view · ${v.title || v.id}`;

  if (v.src) attachVideo();
  else attachSim('Offline simulation: the line view is drawn in your browser from the inspection timeline.');
  if (userAction) el.player.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
}

// ------------------------------------------------------------------- feed --
function buildFeed(tl) {
  // newest first: DOM order is descending by time; not-yet-seen items stay hidden
  feedItems = tl.defects.map((d) => {
    const li = document.createElement('li');
    li.hidden = true;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lv-fi';
    b.dataset.id = String(d.id);
    b.style.setProperty('--c', classes.colorFor(d.class_id, d.class_name));
    const name = classes.labelFor(d.class_id, d.class_name);
    const metre = metreOf(d, tl);
    const pts = defectPoints(d);
    const media = document.createElement('span');
    media.className = 'lv-fi-media';
    if (d.crop) {
      const img = document.createElement('img');
      img.src = d.crop;
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.width = 96;
      img.height = 60;
      img.addEventListener('error', () => {
        img.remove();
        media.classList.add('is-chip');
      });
      media.append(img);
    } else media.classList.add('is-chip');
    const main = document.createElement('span');
    main.className = 'lv-fi-main';
    const nm = document.createElement('span');
    nm.className = 'lv-fi-name';
    const key = document.createElement('i');
    key.setAttribute('aria-hidden', 'true');
    nm.append(key, name);
    const meta = document.createElement('span');
    meta.className = 'lv-fi-meta';
    const size =
      Number.isFinite(Number(d.w_mm)) && Number.isFinite(Number(d.h_mm))
        ? `${fmt(d.w_mm, 0)}×${fmt(d.h_mm, 0)} mm`
        : Number.isFinite(Number(d.length_mm))
          ? `${fmt(d.length_mm)} mm`
          : '';
    meta.textContent = [`at ${fmt(metre)} m`, size, d.frame ? `frame ${d.frame}` : '', `${Math.round((Number(d.score) || 0) * 100)}%`].filter(Boolean).join(' · ');
    main.append(nm, meta);
    const p = document.createElement('span');
    p.className = 'lv-fi-pts';
    p.dataset.points = String(Math.min(4, pts));
    p.textContent = `${pts} pt${pts === 1 ? '' : 's'}`;
    b.append(media, main, p);
    b.setAttribute('aria-label', `${name} at ${fmt(metre)} metres, ${plural(pts, 'point')}, ${Math.round((Number(d.score) || 0) * 100)} percent confidence. Jump to this defect.`);
    b.addEventListener('click', () => seekTo(d));
    li.append(b);
    return { li, b, d };
  });
  el.feed.replaceChildren(...feedItems.slice().reverse().map((x) => x.li));
  el.feedEmpty.hidden = false;
  el.feedCount.textContent = '0';
}

function applySelection() {
  feedItems.forEach((x) => x.b.classList.toggle('is-selected', x.b.dataset.id === String(selectedId)));
  rollMap.select(selectedId);
}

function seekTo(d, metre) {
  if (!current || !current.media) return;
  seekGuard = true;
  if (d) {
    selectedId = d.id;
    clearTimeout(selectTimer);
    selectTimer = setTimeout(() => {
      selectedId = null;
      applySelection();
    }, 3000);
    current.media.currentTime = Math.min(d.t + 0.05, duration());
  } else {
    current.media.currentTime = timeAtMetre(metre, current.item.tl);
  }
  update();
  applySelection();
}

// ----------------------------------------------------------------- toasts --
function toast(d, tl) {
  const name = classes.labelFor(d.class_id, d.class_name);
  const t = document.createElement('div');
  t.className = 'lv-toast';
  t.style.setProperty('--c', classes.colorFor(d.class_id, d.class_name));
  const icon = document.createElement('span');
  icon.className = 'lv-toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '!';
  const body = document.createElement('span');
  body.className = 'lv-toast-body';
  const strong = document.createElement('strong');
  strong.textContent = `Major defect at ${fmt(metreOf(d, tl))} m — ${name.toLowerCase()}`;
  const sub = document.createElement('span');
  sub.textContent = `${plural(defectPoints(d), 'point')} · ${Math.round((Number(d.score) || 0) * 100)}% confidence${d.frame ? ` · frame ${d.frame}` : ''}`;
  body.append(strong, sub);
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'lv-toast-close';
  close.setAttribute('aria-label', 'Dismiss alert');
  close.textContent = '×';
  const remove = () => {
    t.classList.add('is-leaving');
    setTimeout(() => t.remove(), reduced ? 0 : 250);
  };
  close.addEventListener('click', remove);
  body.addEventListener('click', () => seekTo(d));
  t.append(icon, body, close);
  if (d.crop) {
    const img = document.createElement('img');
    img.src = d.crop;
    img.alt = '';
    img.width = 64;
    img.height = 40;
    t.insertBefore(img, body);
  }
  el.toasts.prepend(t);
  while (el.toasts.children.length > MAX_TOASTS) el.toasts.lastElementChild.remove();
  setTimeout(remove, TOAST_MS);
}

// ----------------------------------------------------------------- update --
function setPlaying(on) {
  el.play.classList.toggle('is-playing', on);
  el.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
  el.live.dataset.state = on ? 'live' : 'paused';
  el.liveText.textContent = on ? 'LIVE' : 'PAUSED';
}

function loop() {
  cancelAnimationFrame(raf);
  const step = () => {
    update();
    if (current && current.media && !current.media.paused) raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
}

function update() {
  if (!current || !current.media) return;
  const { media } = current;
  const { tl } = current.item;
  const t = Number(media.currentTime) || 0;
  const dur = duration();
  const final = Boolean(media.ended) || t >= Math.min(dur, tl.duration_s) - 0.05;
  const s = stateAt(t, tl, { final });
  const playing = !media.paused;

  // top bar
  el.clock.textContent = clock(t);
  if (tl.frame_m) {
    const total = tl.frames || Math.ceil(tl.roll_length_m / tl.frame_m);
    el.frame.textContent = `${Math.min(total, Math.max(1, Math.ceil(s.metres / tl.frame_m)))} / ${total}`;
  }

  // KPI tiles
  el.kMetres.textContent = fmt(s.metres);
  el.kDefects.textContent = String(s.count);
  const majors = s.seen.filter((d) => isMajor(d, tl)).length;
  el.kMajor.textContent = `${plural(majors, 'major alert')} (${tl.rules.alert_min_points}+ pts or hole)`;
  el.kPoints.textContent = String(s.points);
  el.kPointsSub.textContent = '4-point system';
  el.kPpu.textContent = s.ppu == null ? (tl.width_m ? '0.0' : '—') : fmt(s.ppu);
  const scaleMax = tl.rules.grade_b_max * 1.5 || 60;
  el.gauge.style.setProperty('--fill', `${Math.min(100, ((s.ppu || 0) / scaleMax) * 100)}%`);
  const key = gradeKey(s.grade);
  el.gauge.dataset.grade = key;
  el.kGradeTile.dataset.grade = key;
  el.kGrade.textContent = s.grade || '—';
  if (s.pending) el.kGradeNote.textContent = `Grading starts after ${fmt(tl.rules.min_grading_m)} m`;
  else if (s.final) el.kGradeNote.textContent = 'Final roll grade';
  else el.kGradeNote.textContent = `Provisional · ${fmt(s.metres)} m inspected`;
  if (s.pending || s.metres <= 0) {
    el.kRate.textContent = '—';
    el.kRateSub.textContent = `after ${fmt(tl.rules.min_grading_m)} m`;
  } else {
    el.kRate.textContent = fmt((s.count / s.metres) * 100);
    el.kRateSub.textContent = 'defects per 100 m';
  }
  if (s.grade !== lastGrade) {
    if (lastGrade !== undefined && s.grade && playing && !seekGuard) {
      el.kGradeTile.classList.remove('flash');
      void el.kGradeTile.offsetWidth;
      el.kGradeTile.classList.add('flash');
      el.announce.textContent = `Roll grade is now ${s.grade} at ${fmt(s.metres)} metres.`;
    }
    lastGrade = s.grade;
  }

  // alerts for defects crossing the beam during normal playback only
  if (playing && !seekGuard && t >= lastT && t - lastT < 1.5) {
    for (const d of tl.defects) {
      if (d.t > lastT + 1e-6 && d.t <= t + 1e-6 && isMajor(d, tl)) toast(d, tl);
    }
  }
  lastT = t;
  seekGuard = false;

  // feed, map, bars
  if (s.count !== lastCount) {
    feedItems.forEach((x, i) => {
      const show = i < s.count;
      if (x.li.hidden === show) {
        x.li.hidden = !show;
        if (show && playing && !reduced && s.count - lastCount <= 2) {
          x.b.classList.remove('is-new');
          void x.b.offsetWidth;
          x.b.classList.add('is-new');
        }
      }
    });
    el.feedEmpty.hidden = s.count > 0;
    el.feedCount.textContent = String(s.count);
    classBars.update(s.seen);
    lastCount = s.count;
    applySelection();
  }
  rollMap.update(s, { playing, reduced });
  trend.render(s.metres);

  // controls
  if (!scrubbing) el.scrub.value = String(t);
  el.scrub.style.setProperty('--p', `${dur > 0 ? (t / dur) * 100 : 0}%`);
  el.scrub.setAttribute('aria-valuetext', `${mmss(t)}, ${fmt(s.metres)} metres inspected`);
  el.time.textContent = `${mmss(t)} / ${mmss(dur)}`;
}

// --------------------------------------------------------------- controls --
function togglePlay() {
  if (!current || !current.media) return;
  const m = current.media;
  if (m.paused) {
    const p = m.play();
    if (p && p.catch) p.catch((err) => console.warn('[demo] play() was blocked', err));
  } else m.pause();
}
function seekBy(delta) {
  if (!current || !current.media) return;
  seekGuard = true;
  current.media.currentTime = Math.min(duration(), Math.max(0, (Number(current.media.currentTime) || 0) + delta));
  update();
}

function initControls() {
  el.play.addEventListener('click', togglePlay);
  el.restart.addEventListener('click', () => {
    if (!current || !current.media) return;
    seekGuard = true;
    current.media.currentTime = 0;
    const p = current.media.play();
    if (p && p.catch) p.catch(() => {});
  });
  el.scrub.addEventListener('input', () => {
    if (!current || !current.media) return;
    scrubbing = true;
    seekGuard = true;
    current.media.currentTime = Number(el.scrub.value);
    update();
  });
  el.scrub.addEventListener('change', () => {
    scrubbing = false;
    update();
  });
  el.stage.addEventListener('click', (e) => {
    if (e.target.closest('button, a')) return;
    togglePlay();
  });
  el.speeds.forEach((b) =>
    b.addEventListener('click', () => {
      el.speeds.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (current && current.media) current.media.playbackRate = Number(b.dataset.rate) || 1;
    }),
  );

  const canFs = Boolean(el.player.requestFullscreen || el.player.webkitRequestFullscreen);
  if (!canFs && !el.video.webkitEnterFullscreen) el.fs.hidden = true;
  el.fs.addEventListener('click', () => {
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (fsEl) {
      (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    } else if (el.player.requestFullscreen) {
      el.player.requestFullscreen().catch(() => {});
    } else if (el.player.webkitRequestFullscreen) {
      el.player.webkitRequestFullscreen();
    } else if (current && current.kind === 'video' && el.video.webkitEnterFullscreen) {
      el.video.webkitEnterFullscreen();
    }
  });
  const onFs = () => {
    const on = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
    el.fs.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    el.fs.classList.toggle('is-on', on);
  };
  document.addEventListener('fullscreenchange', onFs);
  document.addEventListener('webkitfullscreenchange', onFs);

  document.addEventListener('keydown', (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable)) return;
    if (e.key === ' ' || e.key === 'Spacebar') {
      if (tag === 'BUTTON' || tag === 'A' || tag === 'SUMMARY') return; // native activation
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      seekBy(-SEEK_STEP_S);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      seekBy(SEEK_STEP_S);
    }
  });

  el.csv.addEventListener('click', () => {
    if (!current) return;
    const { v, tl } = current.item;
    const csv = buildRollReportCsv(tl, { brand: BRAND_NAME, title: v.title, nameFor: (d) => classes.labelFor(d.class_id, d.class_name) });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${BRAND_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-roll-report-${String(v.id || 'line').replace(/[^a-z0-9_-]+/gi, '-')}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });

  // pause when the tab is hidden, so alerts are not stacked up off-screen
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && current && current.media && !current.media.paused) current.media.pause();
  });
}

// ------------------------------------------------------------------- boot --
async function boot() {
  applyBrand(BRAND_NAME);
  setYear();
  api.onMockChange(showMockBadge);
  initControls();
  setControls(false);
  showOverlay('Loading recordings…');

  const health = await api.init().catch((err) => {
    console.error('[demo] Health could not be loaded', err);
    return null;
  });
  classes = buildClassIndex(health && health.classes);
  rollMap = createRollMap({ root: $('lv-map'), classes, onSeek: seekTo });
  classBars = createClassBars({ root: $('lv-classes'), table: $('lv-table-body'), classes });
  trend = createTrendChart({ root: $('lv-trend') });

  const showcase = await api.getShowcase().catch((err) => {
    console.error('[demo] Showcase could not be loaded', err);
    return null;
  });
  const list = (showcase && Array.isArray(showcase.videos) ? showcase.videos : []).filter((v) => v && v.id && v.timeline);
  if (!list.length) {
    showOverlay('No recordings are available right now. Please try again later.', 'error');
    return;
  }
  videos = await Promise.all(
    list.map(async (v) => {
      try {
        return { v, tl: normalizeTimeline(await api.getJSONUrl(v.timeline)) };
      } catch (err) {
        console.error('[demo] Timeline failed to load', v.timeline, err);
        return { v, tl: null, error: err };
      }
    }),
  );
  const wanted = new URLSearchParams(window.location.search).get('v');
  const playable = videos.filter((x) => x.tl);
  if (!playable.length) {
    showOverlay('The inspection timelines could not be loaded. Please try again later.', 'error');
    renderCards(null);
    return;
  }
  const byParam = playable.find((x) => x.v.id === wanted);
  const longest = playable.reduce((best, x) => (durationOf(x) > durationOf(best) ? x : best), playable[0]);
  select((byParam || longest).v.id);
}

boot();
