// Page chrome: brand, navigation, scroll reveal, counters, hero media, badge.

export function applyBrand(name) {
  document.querySelectorAll('[data-brand]').forEach((n) => {
    n.textContent = name;
  });
  document.querySelectorAll('[data-brand-label]').forEach((n) => {
    n.setAttribute('aria-label', `${name} ${n.getAttribute('data-brand-label')}`.trim());
  });
  if (!document.title.startsWith(name)) document.title = `${name} · ${document.title}`;
}

export function setYear() {
  document.querySelectorAll('[data-year]').forEach((n) => {
    n.textContent = String(new Date().getFullYear());
  });
}

export function initNav() {
  const nav = document.querySelector('.site-nav');
  const toggle = document.getElementById('nav-toggle');
  const menu = document.getElementById('nav-menu');
  if (!nav || !toggle || !menu) return;
  const close = () => {
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
    nav.classList.remove('is-open');
  };
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    nav.classList.toggle('is-open', open);
  });
  menu.addEventListener('click', (e) => {
    if (e.target.closest('a')) close();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && nav.classList.contains('is-open')) {
      close();
      toggle.focus();
    }
  });
  window.matchMedia('(min-width: 900px)').addEventListener('change', close);
  const onScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // highlight the link of the section in view
  const links = [...menu.querySelectorAll('a[href^="#"]')];
  const byId = new Map(links.map((a) => [a.getAttribute('href').slice(1), a]));
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.target.id === 'hero') {
          if (en.isIntersecting) links.forEach((l) => l.removeAttribute('aria-current'));
          return;
        }
        const a = byId.get(en.target.id);
        if (!a) return;
        if (en.isIntersecting) {
          links.forEach((l) => l.removeAttribute('aria-current'));
          a.setAttribute('aria-current', 'true');
        }
      });
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  ['hero', ...byId.keys()].forEach((id) => {
    const s = document.getElementById(id);
    if (s) io.observe(s);
  });
}

export function initReveal(reduced) {
  const items = document.querySelectorAll('.reveal');
  if (reduced || !('IntersectionObserver' in window)) {
    items.forEach((n) => n.classList.add('is-visible'));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          en.target.classList.add('is-visible');
          io.unobserve(en.target);
        }
      });
    },
    { rootMargin: '0px 0px -8% 0px', threshold: 0.08 },
  );
  items.forEach((n) => io.observe(n));
}

export function initCounters(reduced) {
  const items = document.querySelectorAll('[data-count]');
  const render = (n, v) => {
    const d = Number(n.dataset.decimals || 0);
    n.textContent = `${n.dataset.prefix || ''}${v.toFixed(d)}${n.dataset.suffix || ''}`;
  };
  if (reduced || !('IntersectionObserver' in window)) return; // static final values stay in the HTML
  const run = (n) => {
    const target = Number(n.dataset.count);
    const from = Number(n.dataset.from || 0);
    const t0 = performance.now();
    const dur = 1400;
    const step = (now) => {
      const p = Math.min(1, (now - t0) / dur);
      const e = 1 - (1 - p) ** 3;
      render(n, from + (target - from) * e);
      if (p < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((en) => {
        if (en.isIntersecting) {
          run(en.target);
          io.unobserve(en.target);
        }
      });
    },
    { threshold: 0.6 },
  );
  items.forEach((n) => {
    render(n, Number(n.dataset.from || 0));
    io.observe(n);
  });
}

/**
 * Hero background: first showcase video, then the b-roll, else the CSS
 * fabric animation that is always underneath.
 */
export function initHeroMedia(showcase, reduced) {
  const media = document.querySelector('.hero-media');
  const video = document.querySelector('.hero-video');
  if (!media || !video) return;
  const first = showcase && Array.isArray(showcase.videos) ? showcase.videos[0] : null;
  if (reduced) {
    // No moving background; a still poster if one exists.
    if (first && first.poster) media.style.setProperty('--hero-poster', `url(${JSON.stringify(first.poster)})`);
    media.classList.add('has-poster');
    return;
  }
  const candidates = [first && first.src, showcase && showcase.hero_broll].filter(Boolean);
  let i = 0;
  const next = () => {
    if (i >= candidates.length) {
      video.removeAttribute('src');
      media.classList.remove('has-video');
      return;
    }
    video.src = candidates[i];
    i += 1;
    video.load();
    const p = video.play();
    if (p && p.catch) p.catch(() => {});
  };
  video.addEventListener('error', () => {
    console.warn('[demo] Hero video source failed, trying the next one.');
    next();
  });
  video.addEventListener('playing', () => media.classList.add('has-video'));
  next();

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(([en]) => {
      if (!video.getAttribute('src')) return;
      if (en.isIntersecting) {
        const p = video.play();
        if (p && p.catch) p.catch(() => {});
      } else video.pause();
    }).observe(media);
  }
}

export function showMockBadge() {
  const b = document.getElementById('data-badge');
  if (!b || b.dataset.dismissed) return;
  b.hidden = false;
  document.body.classList.add('has-data-badge');
  const close = document.getElementById('data-badge-close');
  if (close && !close.dataset.bound) {
    close.dataset.bound = '1';
    close.addEventListener('click', () => {
      b.hidden = true;
      b.dataset.dismissed = '1';
      document.body.classList.remove('has-data-badge');
    });
  }
}
