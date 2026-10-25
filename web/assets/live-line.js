// "Live line" section: showcase video (or canvas simulation) with a live
// panel synced to media.currentTime from the video's timeline JSON.

import { BRAND_NAME } from './config.js';
import { getJSONUrl } from './api.js';
import { normalizeTimeline, stateAt, metresAt, timeAtMetre, defectPoints, buildRollReportCsv } from './grading.js';
import { SimPlayer } from './sim-player.js';

const fmtTime = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const fmtNum = (v, d = 1) => (Number.isFinite(Number(v)) ? Number(v).toFixed(d) : '—');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function niceStep(length) {
  const steps = [0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000];
  return steps.find((s) => length / s <= 6) || Math.ceil(length / 6);
}

export function initLiveLine({ showcase, classes, reducedMotion }) {
  const root = document.getElementById('live-line');
  if (!root) return;
  const $ = (id) => document.getElementById(id);
  const el = {
    tabs: $('line-tabs'),
    stage: $('player-stage'),
    video: $('line-video'),
    canvas: $('line-sim'),
    overlay: $('player-overlay'),
    note: $('player-note'),
    play: $('btn-play'),
    restart: $('btn-restart'),
    scrub: $('scrub'),
    time: $('time-readout'),
    metres: $('c-metres'),
    metresOf: $('c-metres-of'),
    defects: $('c-defects'),
    points: $('c-points'),
    ppu: $('c-ppu'),
    gauge: $('ppu-gauge'),
    gradeCard: $('grade-card'),
    grade: $('c-grade'),
    gradeNote: $('c-grade-note'),
    rulesNote: $('rules-note'),
    feed: $('feed'),
    feedEmpty: $('feed-empty'),
    feedCount: $('feed-count'),
    rmTrack: $('rm-track'),
    rmInspected: $('rm-inspected'),
    rmBeam: $('rm-beam'),
    rmMarkers: $('rm-markers'),
    rmTicks: $('rm-ticks'),
    rmMeta: $('rm-meta'),
    csv: $('btn-csv'),
    live: $('grade-live'),
  };

  const videos = (showcase && Array.isArray(showcase.videos) ? showcase.videos : []).filter((v) => v && v.timeline);

  let current = null; // { v, tl, media, kind, mediaAbort }
  let selectToken = 0;
  let markers = [];
  let lastCount = -1;
  let lastGrade;
  let scrubbing = false;
  let userPaused = false;
  let inView = false;
  let raf = 0;
  let selectedId = null;
  let selectTimer = 0;

  // ------------------------------------------------------------ overlay --
  function showOverlay(text, kind = 'loading') {
    el.overlay.hidden = false;
    el.overlay.dataset.kind = kind;
    el.overlay.querySelector('.po-text').textContent = text;
  }
  const hideOverlay = () => {
    el.overlay.hidden = true;
  };
  // The stage follows the video's own aspect ratio (e.g. 1920x784 = 2.45:1);
  // the CSS 16:9 value is the fallback, used for the canvas simulation.
  function setStageAspect(w, h) {
    if (w > 0 && h > 0) el.stage.style.aspectRatio = `${w} / ${h}`;
    else el.stage.style.removeProperty('aspect-ratio');
  }

  function setNote(text) {
    el.note.hidden = !text;
    el.note.textContent = text || '';
  }
  function setControlsEnabled(on) {
    [el.play, el.restart, el.scrub, el.csv].forEach((b) => {
      b.disabled = !on;
    });
  }

  if (!videos.length) {
    showOverlay('No showcase video is available right now.', 'error');
    setControlsEnabled(false);
    el.tabs.hidden = true;
    return;
  }

  // --------------------------------------------------------------- tabs --
  const tabButtons = videos.map((v, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'line-tab';
    b.setAttribute('role', 'tab');
    b.id = `line-tab-${i}`;
    b.setAttribute('aria-controls', 'line-panel-region');
    b.textContent = v.title || `Line ${i + 1}`;
    b.addEventListener('click', () => select(i));
    b.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      const next = (i + (e.key === 'ArrowRight' ? 1 : -1) + videos.length) % videos.length;
      tabButtons[next].focus();
      select(next);
    });
    return b;
  });
  el.tabs.replaceChildren(...tabButtons);
  el.tabs.hidden = videos.length < 2;
  const singleTitle = $('line-single-title');
  if (singleTitle) {
    singleTitle.hidden = videos.length > 1;
    singleTitle.textContent = videos[0].title || '';
  }
  function setTabs(index) {
    tabButtons.forEach((b, i) => {
      b.setAttribute('aria-selected', String(i === index));
      b.tabIndex = i === index ? 0 : -1;
    });
  }

  // -------------------------------------------------------------- media --
  const duration = () => {
    if (!current) return 0;
    const d = current.media && current.media.duration;
    return Number.isFinite(d) && d > 0 ? d : current.tl.duration_s;
  };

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
      updateScrubRange();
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
    on('seeked', update);
    on('timeupdate', () => {
      if (media.paused) update();
    });
    setControlsEnabled(true);
    updateScrubRange();
    update();
    maybeAutoplay();
  }

  function attachVideo() {
    const { v } = current;
    el.canvas.hidden = true;
    el.video.hidden = false;
    if (v.poster) el.video.poster = v.poster;
    showOverlay('Loading video…', 'loading');
    const token = selectToken;
    el.video.addEventListener(
      'loadedmetadata',
      () => {
        if (token === selectToken) setStageAspect(el.video.videoWidth, el.video.videoHeight);
      },
      { signal: current.abort.signal },
    );
    el.video.addEventListener(
      'error',
      () => {
        if (token !== selectToken || !current || current.media !== el.video) return;
        console.warn(`[demo] Showcase video ${v.src} could not be loaded; switching to the canvas simulation.`);
        attachSim('The video file is not available, so this is the built-in line simulation driven by the same inspection timeline.');
      },
      { once: true, signal: current.abort.signal },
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
    const sim = new SimPlayer(el.canvas, current.tl, {
      colorFor: classes.colorFor,
      labelFor: classes.labelFor,
    });
    hideOverlay();
    setNote(note);
    bindMedia(sim, 'sim');
  }

  const liveLink = document.getElementById('btn-live-view');

  async function select(index) {
    const v = videos[index];
    if (liveLink && v.id) liveLink.href = `live.html?v=${encodeURIComponent(v.id)}`;
    teardown();
    const token = ++selectToken;
    setTabs(index);
    setNote('');
    setControlsEnabled(false);
    showOverlay('Loading inspection timeline…', 'loading');
    let tl;
    try {
      tl = normalizeTimeline(await getJSONUrl(v.timeline));
    } catch (err) {
      if (token !== selectToken) return;
      console.error('[demo] Timeline failed to load', v.timeline, err);
      showOverlay('The inspection timeline for this video could not be loaded. Please try again later.', 'error');
      return;
    }
    if (token !== selectToken) return;
    current = { v, tl, media: null, kind: null, mediaAbort: null, abort: new AbortController() };
    lastCount = -1;
    lastGrade = undefined;
    userPaused = false;
    buildRollMap(tl);
    describeRules(tl);
    if (v.src) attachVideo();
    else attachSim('Offline simulation: the line view is drawn in your browser from the inspection timeline.');
  }

  // --------------------------------------------------------------- loop --
  function loop() {
    cancelAnimationFrame(raf);
    const step = () => {
      update();
      if (current && current.media && !current.media.paused) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  }

  function setPlaying(on) {
    el.play.classList.toggle('is-playing', on);
    el.play.setAttribute('aria-label', on ? 'Pause' : 'Play');
    el.stage.classList.toggle('is-playing', on);
  }

  function maybeAutoplay() {
    if (reducedMotion || !inView || userPaused || !current || !current.media) return;
    const m = current.media;
    if (m.paused && !m.ended) {
      const p = m.play();
      if (p && p.catch) p.catch(() => {});
    }
  }

  // ------------------------------------------------------------- update --
  function update() {
    if (!current || !current.media) return;
    const { media, tl } = current;
    const t = Number(media.currentTime) || 0;
    const dur = duration();
    const final = Boolean(media.ended) || t >= Math.min(dur, tl.duration_s) - 0.05;
    const s = stateAt(t, tl, { final });

    el.metres.textContent = fmtNum(s.metres);
    el.defects.textContent = String(s.count);
    el.points.textContent = plural(s.points, 'point');
    el.ppu.textContent = s.ppu == null ? (tl.width_m ? '0.0' : '—') : fmtNum(s.ppu);

    const scaleMax = tl.rules.grade_b_max * 1.5 || 60;
    el.gauge.style.setProperty('--fill', `${Math.min(100, ((s.ppu || 0) / scaleMax) * 100)}%`);

    const key = s.grade === 'A' ? 'a' : s.grade === 'B' ? 'b' : s.grade === 'Reject' ? 'reject' : 'pending';
    el.gradeCard.dataset.grade = key;
    el.gauge.dataset.grade = key;
    el.grade.textContent = s.grade || '—';
    if (s.pending) el.gradeNote.textContent = `Grading starts after ${fmtNum(tl.rules.min_grading_m)} m`;
    else if (s.ppu == null) el.gradeNote.textContent = 'Fabric width missing in timeline';
    else if (s.final) el.gradeNote.textContent = 'Final roll grade';
    else el.gradeNote.textContent = `Provisional · ${fmtNum(s.metres)} m inspected`;

    if (s.grade !== lastGrade) {
      if (lastGrade !== undefined && s.grade && !media.paused) {
        el.gradeCard.classList.remove('flash');
        void el.gradeCard.offsetWidth; // restart the animation
        el.gradeCard.classList.add('flash');
        el.live.textContent = `Roll grade is now ${s.grade} at ${fmtNum(s.metres)} metres.`;
      }
      lastGrade = s.grade;
    }

    if (s.count !== lastCount) {
      const animateNew = !media.paused && s.count === lastCount + 1;
      renderFeed(s.seen, animateNew);
      markers.forEach((m, i) => {
        m.hidden = i >= s.count;
        if (animateNew && i === s.count - 1) m.classList.add('is-new');
      });
      lastCount = s.count;
    }

    const frac = tl.roll_length_m > 0 ? (s.metres / tl.roll_length_m) * 100 : 0;
    el.rmInspected.style.width = `${frac}%`;
    el.rmBeam.style.left = `${frac}%`;

    if (!scrubbing) el.scrub.value = String(t);
    el.scrub.style.setProperty('--p', `${dur > 0 ? (t / dur) * 100 : 0}%`);
    el.scrub.setAttribute('aria-valuetext', `${fmtTime(t)}, ${fmtNum(s.metres)} metres inspected`);
    el.time.textContent = `${fmtTime(t)} / ${fmtTime(dur)}`;
  }

  function updateScrubRange() {
    el.scrub.max = String(duration());
    el.scrub.step = '0.01';
  }

  // --------------------------------------------------------------- feed --
  function renderFeed(seen, animateNew) {
    const { tl } = current;
    const items = seen
      .slice()
      .reverse()
      .map((d, i) => {
        const li = document.createElement('li');
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `feed-item${animateNew && i === 0 ? ' is-new' : ''}`;
        b.dataset.id = String(d.id);
        b.style.setProperty('--c', classes.colorFor(d.class_id, d.class_name));
        const name = classes.labelFor(d.class_id, d.class_name);
        const metre = Number.isFinite(Number(d.metre)) ? Number(d.metre) : metresAt(d.t, tl);
        const conf = Math.round((Number(d.score) || 0) * 100);
        const pts = defectPoints(d);
        const len = Number(d.length_mm);
        const sizeText = Number.isFinite(len) ? `${fmtNum(len)} mm` : 'size n/a';

        const chip = document.createElement('span');
        chip.className = 'chip';
        chip.setAttribute('aria-hidden', 'true');
        const main = document.createElement('span');
        main.className = 'fi-main';
        const nm = document.createElement('span');
        nm.className = 'fi-name';
        nm.textContent = name;
        const conf$ = document.createElement('span');
        conf$.className = 'fi-conf';
        conf$.textContent = `${conf}%`;
        nm.append(' ', conf$);
        const meta = document.createElement('span');
        meta.className = 'fi-meta';
        meta.textContent = `at ${fmtNum(metre)} m · ${sizeText}`;
        main.append(nm, meta);
        const p = document.createElement('span');
        p.className = 'fi-pts';
        p.dataset.points = String(pts);
        p.textContent = `${pts} pt${pts === 1 ? '' : 's'}`;
        b.append(chip, main, p);
        b.setAttribute(
          'aria-label',
          `${name} at ${fmtNum(metre)} metres, ${conf} percent confidence, ${sizeText}, ${plural(pts, 'point')}. Jump to this defect in the video.`,
        );
        b.addEventListener('click', () => seekToDefect(d));
        li.append(b);
        return li;
      });
    el.feed.replaceChildren(...items);
    el.feedEmpty.hidden = seen.length > 0;
    el.feedCount.textContent = String(seen.length);
    applySelection();
  }

  function applySelection() {
    el.feed.querySelectorAll('.feed-item').forEach((b) => b.classList.toggle('is-selected', b.dataset.id === String(selectedId)));
    markers.forEach((m) => m.classList.toggle('is-selected', m.dataset.id === String(selectedId)));
  }

  function seekToDefect(d) {
    if (!current || !current.media) return;
    selectedId = d.id;
    clearTimeout(selectTimer);
    selectTimer = setTimeout(() => {
      selectedId = null;
      applySelection();
    }, 2600);
    current.media.currentTime = Math.min(d.t + 0.05, duration());
    update();
    applySelection();
  }

  // ----------------------------------------------------------- roll map --
  function buildRollMap(tl) {
    const width = tl.width_m || 1;
    markers = tl.defects.map((d) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'rm-marker';
      b.hidden = true;
      b.dataset.id = String(d.id);
      const metre = Number.isFinite(Number(d.metre)) ? Number(d.metre) : metresAt(d.t, tl);
      const across = Number.isFinite(Number(d.x_m)) ? Number(d.x_m) / width : 0.5;
      const pts = defectPoints(d);
      b.style.left = `${Math.min(100, Math.max(0, (metre / tl.roll_length_m) * 100))}%`;
      b.style.top = `${Math.min(92, Math.max(8, across * 100))}%`;
      b.style.setProperty('--c', classes.colorFor(d.class_id, d.class_name));
      b.style.setProperty('--s', `${8 + Math.min(4, pts) * 3}px`);
      const name = classes.labelFor(d.class_id, d.class_name);
      b.setAttribute('aria-label', `${name} at ${fmtNum(metre)} metres, ${plural(pts, 'point')}. Jump to this defect.`);
      b.title = `${name} · ${fmtNum(metre)} m · ${plural(pts, 'pt')}`;
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        seekToDefect(d);
      });
      b.addEventListener('animationend', () => b.classList.remove('is-new'));
      return b;
    });
    el.rmMarkers.replaceChildren(...markers);

    const step = niceStep(tl.roll_length_m);
    const ticks = [];
    for (let m = 0; m <= tl.roll_length_m + 1e-6; m += step) ticks.push(m);
    if (tl.roll_length_m - ticks[ticks.length - 1] > step * 0.4) ticks.push(tl.roll_length_m);
    el.rmTicks.replaceChildren(
      ...ticks.map((m) => {
        const s = document.createElement('span');
        s.style.left = `${(m / tl.roll_length_m) * 100}%`;
        s.textContent = `${Number.isInteger(m) ? m : m.toFixed(1)} m`;
        return s;
      }),
    );
    el.rmMeta.textContent = `${fmtNum(tl.roll_length_m)} m long × ${tl.width_m ? fmtNum(tl.width_m, 2) : '?'} m wide · marker size = points`;
    el.metresOf.textContent = `of ${fmtNum(tl.roll_length_m)} m`;
  }

  function describeRules(tl) {
    const { grade_a_max: a, grade_b_max: b } = tl.rules;
    el.rulesNote.textContent = `A ≤ ${a} · B ≤ ${b} · Reject > ${b} points per 100 yd² ${
      tl.rulesFromTimeline ? '(limits set for this roll)' : '(default limits)'
    }. Buyers set their own limits.`;
    el.gauge.style.setProperty('--mark-a', `${(a / (b * 1.5)) * 100}%`);
    el.gauge.style.setProperty('--mark-b', `${(b / (b * 1.5)) * 100}%`);
  }

  el.rmTrack.addEventListener('click', (e) => {
    if (!current || !current.media) return;
    const r = el.rmTrack.getBoundingClientRect();
    const frac = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    current.media.currentTime = timeAtMetre(frac * current.tl.roll_length_m, current.tl);
    update();
  });

  // ----------------------------------------------------------- controls --
  el.play.addEventListener('click', () => {
    if (!current || !current.media) return;
    const m = current.media;
    if (m.paused) {
      userPaused = false;
      const p = m.play();
      if (p && p.catch) p.catch((err) => console.warn('[demo] play() was blocked', err));
    } else {
      userPaused = true;
      m.pause();
    }
  });
  el.restart.addEventListener('click', () => {
    if (!current || !current.media) return;
    current.media.currentTime = 0;
    userPaused = false;
    const p = current.media.play();
    if (p && p.catch) p.catch(() => {});
  });
  el.scrub.addEventListener('input', () => {
    if (!current || !current.media) return;
    scrubbing = true;
    current.media.currentTime = Number(el.scrub.value);
    update();
  });
  el.scrub.addEventListener('change', () => {
    scrubbing = false;
    update();
  });
  el.stage.addEventListener('click', (e) => {
    if (e.target.closest('button, a')) return;
    el.play.click();
  });

  el.csv.addEventListener('click', () => {
    if (!current) return;
    const csv = buildRollReportCsv(current.tl, {
      brand: BRAND_NAME,
      title: current.v.title,
      nameFor: (d) => classes.labelFor(d.class_id, d.class_name),
    });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${BRAND_NAME.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-roll-report-${String(current.v.id || 'line').replace(/[^a-z0-9_-]+/gi, '-')}.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  });

  // Play when the player is mostly visible, pause when it scrolls away.
  if ('IntersectionObserver' in window) {
    const io = new IntersectionObserver(
      ([entry]) => {
        inView = entry.isIntersecting && entry.intersectionRatio >= 0.45;
        if (inView) maybeAutoplay();
        else if (current && current.media && !current.media.paused) current.media.pause();
      },
      { threshold: [0, 0.45, 0.8] },
    );
    io.observe(el.stage);
  }

  select(0);
}
