/* Energie Brandenburg · Service Worker v1.5.0
 * App-Hülle cache-first (im Hintergrund aufgefrischt), data/*.json network-first mit Frist 8 s, danach Cache (Antwort mit Kennzeichen x-energie-cache).
 * Versions-Bump = neuer Cache-Name: alle alten Caches (Hülle und Daten) werden beim Aktivieren gelöscht. */
const VERSION = '1.5.0';
const HUELLE_CACHE = 'energie-huelle-v' + VERSION;
const DATEN_CACHE = 'energie-daten-v' + VERSION;
const HUELLE = ['./', 'index.html', 'app.css', 'app.js', 'schwellen.js', 'legacy-render.js', 'netz.js', 'ha.js', 'region-daten.js', 'risiko.js', 'treffer.js', 'ausfall.js', 'karte.js', 'stromplus.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'manifest.webmanifest', '../tv-nav.js',
  'icons/icon.svg', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png'];
const FRIST_MS = 8000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(HUELLE_CACHE).then((c) => Promise.all(HUELLE.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((n) => n.startsWith('energie-') && n !== HUELLE_CACHE && n !== DATEN_CACHE).map((n) => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('message', (e) => { if (e.data === 'skipWaiting') self.skipWaiting(); });

async function ausCache(r) {
  const m = await caches.match(r, { ignoreSearch: true });
  if (!m) return Response.error();
  const h = new Headers(m.headers); h.set('x-energie-cache', '1');
  return new Response(await m.blob(), { status: m.status, statusText: m.statusText, headers: h });
}

self.addEventListener('fetch', (e) => {
  const r = e.request; if (r.method !== 'GET') return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  if (u.pathname.includes('/data/')) {            // Daten: network-first mit Frist
    const ctl = new AbortController(); const z = setTimeout(() => ctl.abort(), FRIST_MS);
    e.respondWith(fetch(r, { signal: ctl.signal, cache: 'no-store' }).then((res) => {
      clearTimeout(z);
      if (res.ok) { const k = res.clone(); caches.open(DATEN_CACHE).then((c) => c.put(r.url.split('?')[0], k)); return res; }
      return ausCache(r.url.split('?')[0]);
    }).catch(() => { clearTimeout(z); return ausCache(r.url.split('?')[0]); }));
    return;
  }
  e.respondWith(caches.match(r, { ignoreSearch: true }).then((m) => {   // Hülle: cache-first, im Hintergrund auffrischen
    const netz = fetch(r).then((res) => { if (res.ok) { const k = res.clone(); caches.open(HUELLE_CACHE).then((c) => c.put(r, k)); } return res; }).catch(() => m || Response.error());
    return m || netz;
  }));
});
