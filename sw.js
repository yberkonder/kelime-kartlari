// Uygulama dosyalarını önbellekte tutar: internet yokken de açılır.
// Dosyalardan birini değiştirince VERSION'ı artır, telefonlar yeni sürümü alsın.
const VERSION = "kartlar-v31";
const SB = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js";
const FILES = ["./", "index.html", "app.js", "exam.js", "sched.js", "config.js", "data/index.json", "lessons/verbs.json", "exams/telc-a1-1.json", "exams/telc-a2-1.json", "exams/telc-b1-1.json", "exams/telc-b2-1.json", "exams/telc-c1-1.json", "exams/telc-c2-1.json", "manifest.webmanifest", "icon-192.png", "icon-512.png", "apple-touch-icon.png", SB];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith("kartlar-") && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Önce önbellek, arkadan ağdan tazele. Seviye dosyaları (data/*.json) ilk açılışta önbelleğe girer.
// Supabase API isteklerine dokunmaz.
self.addEventListener("fetch", e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== "GET" || (u.origin !== location.origin && r.url !== SB && !r.url.includes("/npm/pdfjs-dist@"))) return;
  e.respondWith(caches.open(VERSION).then(async c => {
    const hit = await c.match(r, { ignoreSearch: true });
    const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
});
