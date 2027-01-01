// Service worker: lets the site install as an app and open fast / offline.
// Site files: network first (so GitHub updates arrive), cached copy if the network is slow (>2.5 s) or offline.
// Firebase SDK, fonts, flag pictures: cached once. Login and progress requests are never cached.
const CACHE = 'ev-v15';   // change together with the ?v= numbers in index.html
const CORE = ['./', 'index.html', 'style.css?v=12', 'app.js?v=12', 'backend.js', 'config.js', 'data.js?v=12', 'manifest.webmanifest', 'icon-192.png'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const NEVER = /firestore\.googleapis|identitytoolkit|securetoken|firebaseinstallations|translate\.google/;
const ONCE = /gstatic\.com\/firebasejs|cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com/;
function save(req, res) { if (res && (res.ok || res.type === 'opaque')) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(req, cp)); } return res; }
function networkFirst(req) {
  return new Promise(resolve => {
    let done = false; const finish = r => { if (!done && r) { done = true; resolve(r); } };
    const timer = setTimeout(() => caches.match(req).then(finish), 6000);
    fetch(req).then(r => { clearTimeout(timer); save(req, r); finish(r); if (!done) resolve(r); })
      .catch(() => { clearTimeout(timer); caches.match(req).then(m => m || (req.mode === 'navigate' ? caches.match('./') : null)).then(m => { if (!done) { done = true; resolve(m || Response.error()); } }); });
  });
}
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (NEVER.test(url.href)) return;
  if (url.origin === location.origin) e.respondWith(networkFirst(req));
  else if (ONCE.test(url.href)) e.respondWith(caches.match(req).then(m => m || fetch(req).then(r => save(req, r))));
});
