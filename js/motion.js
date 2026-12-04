// Motion: a short opening once per session, springy presses, and gentle screen entrances.
// Everything is skipped when the device asks for reduced motion.
const g = () => window.gsap;
export const motionOK = () => !!g() && !matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The opening. The logo is already on screen (boot.js); this adds the wordmark and fades out once the app is ready. */
export function intro({ full = false } = {}) {
  const root = document.documentElement, splash = document.getElementById('splash');
  const mode = root.classList.contains('s-full') ? 'full' : root.classList.contains('s-mark') ? 'mark' : 'none';
  if (mode === 'none') { splash.classList.add('gone'); return Promise.resolve(); }
  if (full) { try { sessionStorage.setItem('myfyn.intro', '1'); } catch {} }
  if (full && mode === 'mark') root.classList.add('s-full');
  const hold = full ? (mode === 'full' ? Math.max(0, 1750 - performance.now()) : 1750) : 0;
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (done) return; done = true; splash.classList.add('out'); setTimeout(() => { splash.classList.add('gone'); resolve(); }, 520); };
    const t = setTimeout(finish, hold);
    splash.addEventListener('pointerdown', () => { clearTimeout(t); finish(); }, { once: true }); // tap to skip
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
