/* صاغة مصر برو — Service Worker
   هيكل التطبيق من الكاش (يعمل بدون إنترنت)، والبيانات دائماً من الشبكة أولاً. */
const VERSION = "sagha-v1.0.1";
const SHELL = [
  ".", "index.html", "assets/style.css", "assets/app.js",
  "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png",
  "icons/maskable-512.png", "icons/apple-touch-icon.png", "icons/favicon.svg"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(SHELL)));
});
self.addEventListener("activate", e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
self.addEventListener("message", e => {
  if (e.data === "SKIP_WAITING") self.skipWaiting();
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;

  /* بيانات الأسعار: الشبكة أولاً، والكاش احتياطي عند انقطاع الاتصال */
  const isData = url.origin !== self.location.origin || url.pathname.includes("/data/");
  if (isData) {
    e.respondWith(
      fetch(e.request)
        .then(res => {
          if (res.ok && url.origin === self.location.origin) {
            const copy = res.clone();
            caches.open(VERSION).then(c => c.put(e.request, copy));
          }
          return res;
        })
        .catch(() => caches.match(e.request))
    );
    return;
  }

  /* هيكل التطبيق: الكاش أولاً مع تحديث في الخلفية */
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then(cached => {
      const network = fetch(e.request).then(res => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then(c => c.put(e.request, copy));
        }
        return res;
      }).catch(() => cached);
      return cached || network;
    })
  );
});
