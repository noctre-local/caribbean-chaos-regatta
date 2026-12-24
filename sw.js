/* CARIBBEAN CHAOS REGATTA — Service Worker */
const CACHE = 'ccr-v28';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './manifest.json',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/models/black-pearl.jpg',
  './assets/models/flying-dutchman.jpg',
  './assets/models/pen-duick.jpg',
  './assets/models/tiki-raft.jpg',
  './assets/models/tonnerre-brule.jpg',
  './assets/models/black-pearl.glb',
  './assets/models/flying-dutchman.glb',
  './assets/models/pen-duick.glb',
  './assets/models/tiki-raft.glb',
  './assets/models/tonnerre-brule.glb',
  './assets/models/dolphin.glb',
  './assets/models/siren.glb',
  './assets/models/island.glb',
  './assets/models/rum-barrel.glb',
  './assets/models/bottle_rum1.glb',
  './assets/models/bottle_rum2.glb',
  './assets/audio/music1.mp3',
  './assets/audio/music2.mp3',
  './assets/audio/music3.mp3',
  './assets/audio/music4.mp3',
  './assets/audio/foghorn.mp3',
  './assets/audio/dammafra-seagulls-435999.mp3',
  './src/main.js',
  './src/arcade.js',
  './src/chiptune.js',
  './src/invaders.js',
  './src/caleEnVrac.js',
  './src/config.js',
  './src/weather.js',
  './src/audio.js',
  './src/sea.js',
  './src/oceanTextures.js',
  './src/foamMap.js',
  './src/splash.js',
  './src/sky.js',
  './src/boatFactory.js',
  './src/world.js',
  './src/controls.js',
  './src/hazards.js',
  './src/hud.js',
  './src/pwa.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      // addAll échoue si un seul asset manque : on tolère les échecs un par un.
      await Promise.allSettled(ASSETS.map((url) => cache.add(url)));
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  // Ne met pas en cache les appels météo ni les CDN tiers (Three.js géré par le navigateur).
  if (url.origin !== self.location.origin) return;

  const isCode = /\.(html|js|css)$/.test(url.pathname) || url.pathname.endsWith('/');
  if (isCode) {
    // Network-First pour le code : jamais bloqué sur une ancienne version quand le réseau répond,
    // cache en secours hors-ligne.
    event.respondWith(
      fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() =>
        caches.match(request, { ignoreSearch: true }).then((cached) => cached || caches.match('./index.html'))
      )
    );
    return;
  }

  // Cache-First pour les assets lourds (.glb, .mp3, images) : offline rapide, mise à jour en arrière-plan.
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      }).catch(() => null);
      if (cached) return cached;
      return network.then((r) => r || caches.match('./index.html'));
    })
  );
});
