/* Endless Drive service worker: offline play, with updates the player approves.
   Bump CACHE on every release or phones keep the old build. */
const CACHE = 'drive-v45';

const PRECACHE = [
  './', './index.html', './manifest.webmanifest', './icon-192.png', './icon-512.png',
  './vendor/three.module.min.js',
  './src/main.js', './src/save.js', './src/util.js', './src/physics.js', './src/input.js', './src/audio.js',
  './src/world/endless.js', './src/world/road.js', './src/world/terrain.js', './src/world/themes/alpine.js', './src/world/themes/highway.js', './src/world/themes/trail.js', './src/world/themes/wild.js', './src/world/themes/city.js', './src/world/city.js', './src/fx/post.js', './src/fx/textures.js', './src/world/rocks.js', './src/suspension.js', './src/world/traffic.js',
  './src/cars/index.js', './src/cars/generator.js', './src/cars/models.js', './vendor/addons/loaders/GLTFLoader.js', './vendor/addons/utils/BufferGeometryUtils.js', './src/cars/templates.js', './src/cars/names.js', './src/cars/sounds.js',
  './src/cars/data/hyper.js', './src/cars/data/super.js', './src/cars/data/rally.js',
  './src/cars/data/drift.js', './src/cars/data/offroad.js', './src/cars/data/special.js', './src/cars/data/gt.js', './src/cars/data/racing.js', './src/cars/data/formula.js',
];

self.addEventListener('install', (e) => {
  // no skipWaiting here: the new version waits until the player taps Update
  e.waitUntil(caches.open(CACHE).then((c) => Promise.allSettled(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' }))))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  e.respondWith(
    caches.match(r, { ignoreSearch: true }).then((hit) => hit || fetch(r).then((resp) => {
      if (resp.ok) { const cp = resp.clone(); caches.open(CACHE).then((c) => c.put(r, cp)).catch(() => {}); }
      return resp;
    }).catch(() => caches.match('./index.html')))
  );
});
