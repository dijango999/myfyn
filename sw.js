// Caches MyFyn's own code so the app opens quickly. It never stores financial data:
// OneDrive and Microsoft requests go to other sites and are not touched here.
const CACHE = 'myfyn-0.10.1';
const SHELL = ['./assets/mark.png', './', 'index.html', 'css/app.css?v=0.10.1', 'js/app.js?v=0.10.1', 'js/config.js', 'js/auth.js', 'js/drive.js', 'js/crypto.js', 'js/store.js', 'js/motion.js', 'js/money.js', 'js/ledger.js', 'js/fx.js', 'js/finance.js', 'js/quick.js', 'js/life.js', 'js/assets.js', 'js/lifekit.js', 'js/parse.js', 'js/gmail.js', 'js/imports.js', 'js/goldlink.js', 'js/ics.js', 'js/connect.js', 'js/famitem.js', 'js/family.js', 'js/companion.js', 'js/sections.js', 'js/ai.js', 'js/applock.js', 'js/device.js', 'js/boot.js', 'js/renolink.js', 'js/statement.js', 'js/monthmail.js', 'vendor/gsap.min.js?v=3.15.1', 'vendor/sodium.mjs', 'vendor/libsodium-sumo.mjs', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
// Network first, so a new version arrives straight away; the cached copy is only used when offline.
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.search.includes('code=')) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request).then((r) => r || caches.match('./'))));
});
