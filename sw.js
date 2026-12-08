const cacheName = 'questflow-2.0.3';
const files = ['./','./index.html','./app.js?v=2.0.3','./model.js','./storage.js','./cloud.js?v=2.0.3','./cloud-config.js?v=2.0.3','./sync-model.js?v=2.0.3','./style.css','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(cacheName).then(cache => cache.addAll(files)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('questflow-') && key !== cacheName).map(key => caches.delete(key)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  if (url.pathname.endsWith('/cloud-config.js')) {
    e.respondWith(caches.open(cacheName).then(async cache=>{
      try {
        const response=await fetch(e.request,{cache:'no-cache'});
        if(response.ok)await cache.put(e.request,response.clone());
        return response;
      } catch { return cache.match(e.request); }
    }));
    return;
  }
  if (e.request.mode === 'navigate') e.respondWith(fetch(e.request).catch(() => caches.match('./index.html')));
  else e.respondWith(caches.open(cacheName).then(cache => cache.match(e.request)).then(response => response || fetch(e.request)));
});


