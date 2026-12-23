// Service worker de la copia de GitHub Pages: guarda los clientes ya
// visitados (HTML/EPK de hasta 184 MB) para que volver a entrar no
// re-descargue todo el archivo. La versión de la caché es el commit del
// despliegue (el workflow sustituye __IES_CACHE_VERSION__ al montar el
// sitio): al desplegar una versión nueva, la caché anterior se borra en
// la activación y el primer acceso vuelve a bajar de la red.
// Estrategia:
// - Portada y packs.html (fuera de las carpetas de cliente): red primero,
//   con la caché como reserva sin conexión — así el SW nuevo se estrena
//   al instante tras desplegar.
// - Páginas de cliente (/v188/, /vbv/…) y sus assets (.epk/.zip/.wasm):
//   caché primero. Las navegaciones a cliente se guardan sin la query
//   (?instancia=, ?touch=…) para no duplicar 80-184 MB por variante.
var CACHE = 'ies-clientes-__IES_CACHE_VERSION__';
var CLIENTE = /\/v(188|262|263|264|vbv|vbedrock|v152|v188w|v1122|v1122w)(\/|$)/;

self.addEventListener('install', function () { self.skipWaiting(); });

self.addEventListener('activate', function (ev) {
  ev.waitUntil((async function () {
    var ks = await caches.keys();
    await Promise.all(ks.filter(function (k) {
      return k.indexOf('ies-clientes-') === 0 && k !== CACHE;
    }).map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', function (ev) {
  var req = ev.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  var esCliente = CLIENTE.test(url.pathname);
  var esAsset = /\.(epk|zip|wasm)$/.test(url.pathname) || url.pathname.indexOf('/vbv-mods/') >= 0;

  if (!esCliente && !esAsset) {
    // Red primero (portada, packs.html): que el SW nuevo se note al desplegar.
    ev.respondWith(fetch(req).then(function (res) {
      var copia = res.clone();
      caches.open(CACHE).then(function (c) { c.put(req, copia); }).catch(function () {});
      return res;
    }).catch(function () { return caches.match(req); }));
    return;
  }

  // Caché primero (clientes y assets): entrar la segunda vez es instantáneo.
  ev.respondWith((async function () {
    var cache = await caches.open(CACHE);
    var clave = (esCliente && req.mode === 'navigate')
      ? new Request(url.origin + url.pathname)
      : req;
    var enCache = await cache.match(clave, { ignoreSearch: true });
    if (enCache) return enCache;
    var red = await fetch(req);
    if (red.ok) cache.put(clave, red.clone()).catch(function () {});
    return red;
  })());
});
