// Motion: a short opening once per session, springy presses, and gentle screen entrances.
// Everything is skipped when the device asks for reduced motion.
const g = () => window.gsap;
export const motionOK = () => !!g() && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Plays the opening (first open of the session only). Resolves when the app can be shown. */
export function intro() {
  const splash = document.getElementById('splash');
  let seen = false; try { seen = sessionStorage.getItem('myfyn.intro') === '1'; sessionStorage.setItem('myfyn.intro', '1'); } catch {}
  if (seen || !motionOK()) { splash.classList.add('gone'); return Promise.resolve(); }
  const G = g();
  return new Promise((resolve) => {
    G.set('#ring', { strokeDashoffset: 100 }); G.set('#rise', { strokeDashoffset: 100 }); G.set('#dot', { scale: 0, svgOrigin: '84 44' });
    G.set('#word span', { yPercent: 115 }); G.set('#tagline', { opacity: 0, y: 8 }); G.set('.mark', { scale: 0.6, opacity: 0 });
    G.set('#app', { opacity: 0 });
    const done = () => { splash.classList.add('gone'); G.set(splash, { clearProps: 'all' }); resolve(); };
    const tl = G.timeline({ onComplete: done })
      .to('.mark', { scale: 1, opacity: 1, duration: 0.55, ease: 'back.out(2)' })
      .to('#ring', { strokeDashoffset: 0, duration: 0.9, ease: 'power2.inOut' }, 0.1)
      .to('#rise', { strokeDashoffset: 0, duration: 0.55, ease: 'power2.out' }, 0.45)
      .to('#dot', { scale: 1, duration: 0.45, ease: 'back.out(3)' }, 0.9)
      .to('#word span', { yPercent: 0, duration: 0.6, stagger: 0.05, ease: 'power4.out' }, 0.55)
      .to('#tagline', { opacity: 1, y: 0, duration: 0.5, ease: 'power2.out' }, 0.85)
      .to(splash, { clipPath: 'circle(0% at 50% 42%)', duration: 0.75, ease: 'power3.inOut' }, 1.65)
      .to('#app', { opacity: 1, duration: 0.5, ease: 'power2.out' }, 1.85);
    G.set(splash, { clipPath: 'circle(150% at 50% 42%)' });
    splash.addEventListener('pointerdown', () => tl.progress(1), { once: true }); // tap to skip
  });
}

/** Squeeze on press, spring back on release, light bloom where the finger lands. */
export function press(el) {
  if (!el || el.dataset.press) return; el.dataset.press = '1';
  el.addEventListener('pointerdown', (e) => {
    if (!motionOK() || el.disabled) return;
    const G = g();
    G.to(el, { scale: 0.94, duration: 0.12, ease: 'power2.out', overwrite: 'auto' });
    const r = el.getBoundingClientRect(), d = Math.max(r.width, r.height) * 2.2, s = document.createElement('span');
    s.className = 'rip'; s.style.cssText = `left:${e.clientX - r.left}px;top:${e.clientY - r.top}px;width:${d}px;height:${d}px`;
    el.append(s);
    G.fromTo(s, { xPercent: -50, yPercent: -50, scale: 0, opacity: 0.9 }, { scale: 1, opacity: 0, duration: 0.7, ease: 'power2.out', onComplete: () => s.remove() });
    try { navigator.vibrate?.(8); } catch {}
  });
  const up = () => motionOK() && g().to(el, { scale: 1, duration: 0.75, ease: 'elastic.out(1.1, 0.4)', overwrite: 'auto' });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => el.addEventListener(ev, up));
}

export function enter(view) {
  if (!motionOK()) return;
  g().from(view.children, { y: 14, opacity: 0, duration: 0.45, stagger: 0.035, ease: 'power3.out', clearProps: 'transform,opacity' });
  const hero = view.querySelector('.hero');
  if (hero) g().from(hero, { scale: 0.94, rotationX: 12, transformPerspective: 800, duration: 0.9, ease: 'elastic.out(1, 0.65)', clearProps: 'transform' });
}

export function toastIn(t) { if (motionOK()) g().fromTo(t, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.35, ease: 'power3.out' }); else t.style.opacity = 1; }
export function sheetIn(s) { if (motionOK()) g().fromTo(s, { yPercent: 100 }, { yPercent: 0, duration: 0.45, ease: 'power4.out' }); }
export function sheetOut(s, cb) { if (motionOK()) g().to(s, { yPercent: 100, duration: 0.25, ease: 'power2.in', onComplete: cb }); else cb(); }
