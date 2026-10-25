// Canvas line simulator with a <video>-like interface (currentTime, duration,
// paused, ended, play(), pause() and media events). Used when a showcase
// video has no `src` or the file cannot be loaded, so the live panel still
// runs from the same timeline. Illustrative only, not model output.

import { fabricTile, defectKind, drawDefect, lightFabric, hashString } from './fabric.js';

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

export class SimPlayer extends EventTarget {
  constructor(canvas, timeline, { colorFor, labelFor, title = '' }) {
    super();
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.tl = timeline;
    this.colorFor = colorFor;
    this.labelFor = labelFor;
    this.title = title;
    this.duration = timeline.duration_s;
    this.playbackRate = 1;
    this.paused = true;
    this.ended = false;
    this.readyState = 4;
    this._t = 0;
    this._raf = 0;
    this._last = 0;
    this._dpr = 1;
    this._step = this._step.bind(this);
    this._ro = new ResizeObserver(() => this._resize());
    this._ro.observe(canvas);
    this._resize();
    queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')));
  }

  get currentTime() {
    return this._t;
  }

  set currentTime(v) {
    this._t = clamp(Number(v) || 0, 0, this.duration);
    this.ended = this._t >= this.duration;
    this.render();
    this.dispatchEvent(new Event('seeked'));
    this.dispatchEvent(new Event('timeupdate'));
  }

  play() {
    if (this.ended || this._t >= this.duration) {
      this._t = 0;
      this.ended = false;
    }
    if (!this.paused) return Promise.resolve();
    this.paused = false;
    this._last = performance.now();
    this.dispatchEvent(new Event('play'));
    this._raf = requestAnimationFrame(this._step);
    return Promise.resolve();
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    cancelAnimationFrame(this._raf);
    this.dispatchEvent(new Event('pause'));
  }

  destroy() {
    this.paused = true;
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
  }

  _step(now) {
    if (this.paused) return;
    const dt = Math.min(0.1, (now - this._last) / 1000);
    this._last = now;
    this._t += dt * (Number(this.playbackRate) || 1);
    if (this._t >= this.duration) {
      this._t = this.duration;
      this.paused = true;
      this.ended = true;
      this.render();
      this.dispatchEvent(new Event('timeupdate'));
      this.dispatchEvent(new Event('pause'));
      this.dispatchEvent(new Event('ended'));
      return;
    }
    this.render();
    this.dispatchEvent(new Event('timeupdate'));
    this._raf = requestAnimationFrame(this._step);
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width) return;
    this._dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(Math.min(1920, rect.width * this._dpr));
    const h = Math.round(w * (rect.height / rect.width));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.render();
  }

  render() {
    const { ctx, canvas, tl } = this;
    const W = canvas.width;
    const H = canvas.height;
    if (!W || !H) return;
    const dpr = this._dpr;
    const t = this._t;
    const widthM = tl.width_m || 1.6;
    const speedMs = (tl.speed_m_min || (tl.roll_length_m / tl.duration_s) * 60) / 60;

    // machine background
    ctx.fillStyle = '#05080f';
    ctx.fillRect(0, 0, W, H);

    const fabTop = Math.max(H * 0.09, 26 * dpr);
    const fabH = H - fabTop * 2;
    const compact = W / dpr < 560;
    const pxPerM = fabH / widthM;
    const speedPx = speedMs * pxPerM;
    const beamX = W * 0.62;

    // fabric, moving right to left towards the winder
    const tile = fabricTile({ size: 192, cell: dpr >= 1.75 ? 6 : dpr >= 1.25 ? 4 : 3, seed: 5 });
    const offset = (t * speedPx) % tile.width;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, fabTop, W, fabH);
    ctx.clip();
    ctx.translate(-offset, fabTop);
    ctx.fillStyle = ctx.createPattern(tile, 'repeat');
    ctx.fillRect(0, 0, W + tile.width, fabH);
    ctx.restore();

    // selvedges with stenter pin marks
    ctx.fillStyle = 'rgba(120, 128, 140, 0.55)';
    ctx.fillRect(0, fabTop, W, 5 * dpr);
    ctx.fillRect(0, fabTop + fabH - 5 * dpr, W, 5 * dpr);
    ctx.fillStyle = 'rgba(40, 46, 58, 0.7)';
    const pinGap = 14 * dpr;
    const pinOff = (t * speedPx) % pinGap;
    for (let x = -pinOff; x < W; x += pinGap) {
      ctx.fillRect(x, fabTop + 1.5 * dpr, 2 * dpr, 2 * dpr);
      ctx.fillRect(x, fabTop + fabH - 3.5 * dpr, 2 * dpr, 2 * dpr);
    }

    // defects
    const visible = [];
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, fabTop, W, fabH);
    ctx.clip();
    for (const d of tl.defects) {
      const x = beamX + (d.t - t) * speedPx;
      if (x < -W * 0.5 || x > W * 1.5) continue;
      const kind = defectKind(d.class_name);
      const lenPx = (Number(d.length_mm) || 20) / 1000 * pxPerM;
      const yC = fabTop + clamp((Number(d.x_m) || widthM / 2) / widthM, 0.04, 0.96) * fabH;
      let w;
      let h;
      if (kind === 'warp') {
        w = clamp(lenPx, 40 * dpr, W * 0.35);
        h = 4 * dpr;
      } else if (kind === 'weft') {
        w = 4 * dpr;
        h = clamp(lenPx, 40 * dpr, fabH * 0.8);
      } else if (kind === 'band') {
        w = 16 * dpr;
        h = fabH;
      } else if (kind === 'knot') {
        w = h = clamp(lenPx, 9 * dpr, 22 * dpr);
      } else {
        w = clamp(lenPx, 16 * dpr, fabH * 0.45);
        h = w * 0.78;
      }
      const bx = x - w / 2;
      const by = kind === 'band' ? fabTop : clamp(yC - h / 2, fabTop + 4 * dpr, fabTop + fabH - h - 4 * dpr);
      drawDefect(ctx, kind, bx, by, w, h, hashString(`d${d.id}`), dpr);
      if (d.t <= t + 1e-6) visible.push({ d, bx, by, w, h });
    }
    ctx.restore();

    lightFabric(ctx, 0, fabTop, W, fabH);

    // inspected side tint
    const tint = ctx.createLinearGradient(0, 0, beamX, 0);
    tint.addColorStop(0, 'rgba(46, 230, 224, 0.0)');
    tint.addColorStop(1, 'rgba(46, 230, 224, 0.07)');
    ctx.fillStyle = tint;
    ctx.fillRect(0, fabTop, beamX, fabH);

    // detection boxes for defects that have passed the beam
    ctx.font = `600 ${Math.round(12 * dpr)}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textBaseline = 'middle';
    for (const { d, bx, by, w, h } of visible) {
      const color = this.colorFor(d.class_id, d.class_name);
      const pad = 6 * dpr;
      const age = t - d.t;
      const flash = age < 0.5 ? 1 - age / 0.5 : 0;
      ctx.lineWidth = (2 + flash * 2) * dpr;
      ctx.strokeStyle = color;
      ctx.shadowColor = color;
      ctx.shadowBlur = (6 + flash * 18) * dpr;
      ctx.strokeRect(bx - pad, by - pad, w + pad * 2, h + pad * 2);
      ctx.shadowBlur = 0;
      const label = `${this.labelFor(d.class_id, d.class_name)} ${Math.round((Number(d.score) || 0) * 100)}%`;
      const tw = ctx.measureText(label).width + 10 * dpr;
      const th = 18 * dpr;
      let lx = bx - pad;
      let ly = by - pad - th;
      if (ly < fabTop) ly = by + h + pad;
      lx = Math.min(lx, W - tw - 2 * dpr); // no left clamp: the label leaves with its box
      ctx.fillStyle = color;
      ctx.fillRect(lx, ly, tw, th);
      ctx.fillStyle = '#06101c';
      ctx.fillText(label, lx + 5 * dpr, ly + th / 2 + 0.5);
    }

    // scan beam
    const glow = ctx.createLinearGradient(beamX - 60 * dpr, 0, beamX + 8 * dpr, 0);
    glow.addColorStop(0, 'rgba(46, 230, 224, 0)');
    glow.addColorStop(0.85, 'rgba(46, 230, 224, 0.16)');
    glow.addColorStop(1, 'rgba(46, 230, 224, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(beamX - 60 * dpr, fabTop - 8 * dpr, 68 * dpr, fabH + 16 * dpr);
    ctx.fillStyle = 'rgba(150, 255, 250, 0.95)';
    ctx.shadowColor = '#2ee6e0';
    ctx.shadowBlur = 16 * dpr;
    ctx.fillRect(beamX - 1 * dpr, fabTop - 10 * dpr, 2 * dpr, fabH + 20 * dpr);
    ctx.shadowBlur = 0;

    // HUD (kept clear of the stage corner brackets)
    const metres = Math.min(tl.roll_length_m, t * speedMs);
    const pad = (compact ? 30 : 34) * dpr;
    const topY = fabTop - 9 * dpr;
    const botY = H - 9 * dpr;
    ctx.font = `600 ${Math.round((compact ? 10 : 11) * dpr)}px ui-monospace, Consolas, monospace`;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = 'rgba(232, 238, 248, 0.85)';
    ctx.textAlign = 'left';
    ctx.fillText(compact ? `SIM · ${Math.round(speedMs * 60)} m/min` : `SIMULATED LINE VIEW · ${Math.round(speedMs * 60)} m/min`, pad, topY);
    ctx.textAlign = 'right';
    ctx.fillText(`${metres.toFixed(1)} / ${tl.roll_length_m.toFixed(1)} m`, W - pad, topY);
    ctx.fillStyle = 'rgba(232, 238, 248, 0.6)';
    if (!compact) ctx.fillText(`width ${widthM.toFixed(2)} m`, W - pad, botY);
    ctx.textAlign = 'left';
    ctx.fillText(compact ? '← winder' : '← to winder', pad, botY);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(150, 255, 250, 0.9)';
    ctx.fillText('CAMERA', beamX, botY);
    ctx.textAlign = 'left';
  }
}
