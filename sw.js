const CACHE_NAME = "tracker-ui-v55";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./manifest.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./js/api.js",
  "./js/utils.js",
  "./js/gemini_client.js",
  "./js/targets.js",
  "./js/state.js",
  "./js/modules.js",
  "./js/nutrition.js",
  "./js/log.js",
  "./js/overview.js",
  "./js/insights_deep.js",
  "./js/chart_lab.js",
  "./js/help.js",
  "./js/chat.js",
  "./js/coach.js",
  "./js/insights.js"
];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET" || !e.request.url.startsWith(self.location.origin)) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
