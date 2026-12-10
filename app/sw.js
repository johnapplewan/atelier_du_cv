// Service worker de l'atelier : permet l'installation sur l'écran d'accueil et l'usage hors ligne.
// Met en cache les fichiers statiques du site ; ne met JAMAIS en cache /api/ (recherches, synchronisation).
const VERSION = "atelier-v1";
const SHELL = ["./", "../prompts.js", "../vendor/fonts.css", "../vendor/html2canvas.min.js", "../vendor/jspdf.umd.min.js", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => Promise.all(SHELL.map((u) => c.add(u).catch(() => null)))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin || url.pathname.startsWith("/api/")) return;   // réseau seul
  if (req.mode === "navigate") {   // page : réseau d'abord, copie en cache si hors ligne
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(VERSION).then((x) => x.put(req, c)); return r; }).catch(() => caches.match(req).then((r) => r || caches.match("./"))));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => {   // fichier : copie en cache, mise à jour en arrière-plan
    const net = fetch(req).then((r) => { if (r.ok) { const c = r.clone(); caches.open(VERSION).then((x) => x.put(req, c)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
