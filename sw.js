// Qaytar — oflayn ishlash uchun service worker.
// Ilovani yangilaganda VERSION ni oshiring, shunda telefonlar yangi nusxani oladi.
const VERSION = 'qaytar-v41';
const FILES = ['./', './index.html', './i18n.js', './stats.js', './sale.js', './pay.js', './tgbot.js', './sync.js', './account.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-180.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Avval tarmoqdan olishga harakat qiladi (yangi versiya bo'lsa keladi), internet bo'lmasa keshdan beradi.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    // cache: 'no-cache' — GitHub'ning 10 daqiqalik keshini chetlab, yangi versiyani darhol olish
    (e.request.mode === 'navigate' ? fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }) : fetch(e.request, { cache: 'no-cache' }))
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('./index.html')))
  );
});
