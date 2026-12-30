// Deixa o app abrir mesmo sem internet. Busca sempre a versão nova primeiro;
// só usa a cópia guardada quando não consegue conectar. Os dados (/api) nunca ficam em cache.
const CACHE = 'financas-v2';
const ARQUIVOS = ['./', 'index.html', 'style.css', 'firebase-config.js', 'nucleo.js', 'dados.js', 'app.js', 'manifest.webmanifest', 'icones/icone-192.png', 'icones/icone-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  // biblioteca do Firebase (versão fixa): guarda uma vez e usa a cópia, para abrir sem internet
  if (e.request.method === 'GET' && url.hostname === 'www.gstatic.com' && url.pathname.startsWith('/firebasejs/')) {
    e.respondWith(caches.match(e.request).then(c => c || fetch(e.request).then(r => {
      const copia = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, copia)); return r;
    })));
    return;
  }
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  e.respondWith(
    fetch(e.request)
      .then(r => { const copia = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copia)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
