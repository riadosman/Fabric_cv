// Entry point. Loads data (backend or offline mock) and starts each section.
// Sections are independent: one failing does not stop the others.

import { BRAND_NAME } from './config.js';
import * as api from './api.js';
import { buildClassIndex } from './classes.js';
import { applyBrand, setYear, initNav, initReveal, initCounters, initHeroMedia, showMockBadge } from './ui.js';
import { initLiveLine } from './live-line.js';
import { initTryIt } from './try-it.js';
import { initLibrary } from './library.js';

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function safely(name, fn) {
  try {
    return fn();
  } catch (err) {
    console.error(`[demo] ${name} failed to start`, err);
    return undefined;
  }
}

async function settle(promise, label) {
  try {
    return await promise;
  } catch (err) {
    console.error(`[demo] ${label} could not be loaded`, err);
    return null;
  }
}

async function boot() {
  applyBrand(BRAND_NAME);
  setYear();
  safely('navigation', initNav);
  safely('reveal', () => initReveal(reduced));
  safely('counters', () => initCounters(reduced));
  api.onMockChange(showMockBadge);

  const health = await settle(api.init(), 'Health');
  const [samples, showcase] = await Promise.all([settle(api.getSamples(), 'Samples'), settle(api.getShowcase(), 'Showcase')]);
  const classes = buildClassIndex(health && health.classes);

  safely('hero', () => initHeroMedia(showcase, reduced));
  safely('defect library', () => initLibrary({ classes }));
  safely('live line', () => initLiveLine({ showcase, classes, reducedMotion: reduced }));
  safely('try it', () => initTryIt({ samples, classes, health }));
}

boot();
