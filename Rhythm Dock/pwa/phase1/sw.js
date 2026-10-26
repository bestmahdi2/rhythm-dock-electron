'use strict';
const VERSION = 'phase1-v1';
// Scope-specific cache names keep this disposable lab away from Lyrion and the
// future root PWA. Imported audio is never stored or deleted by this worker.
const PREFIX = `rhythm-lab:${new URL(self.registration.scope).pathname}:`;
const CACHE = PREFIX + VERSION;
const SHELL = ['./', './index.html', './style.css', './app.js', './storage.js', './manifest.webmanifest', './icon.svg', './icon-192.png', './icon-512.png', './icon-maskable.png'];
const urls = SHELL.map(file => new URL(file, self.registration.scope).href);
self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  try {
    for (const url of urls) {
      const response = await fetch(new Request(url, {cache: 'reload'}));
      if (!response.ok || response.redirected) throw new Error('Incomplete offline shell');
      const type = response.headers.get('content-type') || '';
      if ((/\.js$/.test(url) && !/javascript/.test(type)) || (/\.css$/.test(url) && !/text\/css/.test(type))) throw new Error('Wrong shell asset type');
      await cache.put(url, response);
    }
  } catch (error) { await caches.delete(CACHE); throw error; }
  // No skipWaiting: never force a new shell into an active playback session.
})()));
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !urls.includes(event.request.url)) return;
  // Only exact app shell URLs; never turn API/media/unknown-route errors into HTML.
  event.respondWith((async () => (await caches.open(CACHE)).match(event.request).then(response => response || fetch(event.request)))());
});
self.addEventListener('message', event => {
  if (event.data !== 'SHELL_STATUS' || !event.ports[0]) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const complete = (await Promise.all(urls.map(url => cache.match(url)))).every(Boolean);
    event.ports[0].postMessage({version: VERSION, complete, assets: urls.length});
  })());
});
