/* Schutz-Worker (Passwortschutz, 16.12.2026): Seiten- und Code-Dateien liegen verschlüsselt (AES-256-GCM) unter enc/.
 * Der Schlüssel liegt nach der Anmeldung nur im Gerät (IndexedDB "mawo-gate", nicht auslesbar). Der Worker entschlüsselt
 * beim Abruf und liefert die Dateien unter ihren normalen Adressen; ohne Schlüssel gibt es nur die Passwortmaske. */
var APP = "energie", BAU = "57636b375799-672f7f";
var ENC = ["STAND.md","app.js","app/app.css","app/app.js","app/ausfall.js","app/ha.js","app/index.html","app/karte.js","app/legacy-render.js","app/netz.js","app/region-daten.js","app/risiko.js","app/schwellen.js","app/stromplus.js","app/treffer.js","app/update-hinweis.js","app/vendor/leaflet/images/layers-2x.png","app/vendor/leaflet/images/layers.png","app/vendor/leaflet/images/marker-icon-2x.png","app/vendor/leaflet/images/marker-icon.png","app/vendor/leaflet/images/marker-shadow.png","app/vendor/leaflet/leaflet.css","app/vendor/leaflet/leaflet.js","index.html","klassisch.html","style.css","tv-nav.js"], HTML = ["app/index.html","index.html","klassisch.html"], OFFEN = [".gitignore","README.md","app/manifest.webmanifest","tv-icon.png"], ALT = ["energie-"];
var PRE = APP + "-gate-", C_APP = PRE + "app-" + BAU, C_OFFEN = PRE + "offen-" + BAU, C_DATEN = PRE + "daten";
var BASIS = new URL("../", self.location).href;
var TYPEN = { js: "text/javascript", mjs: "text/javascript", css: "text/css", html: "text/html", json: "application/json", geojson: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", ico: "image/x-icon", webmanifest: "application/manifest+json", txt: "text/plain", md: "text/plain", woff: "font/woff", woff2: "font/woff2", mp3: "audio/mpeg", m4a: "audio/mp4", mp4: "video/mp4", wasm: "application/wasm", xml: "application/xml", csv: "text/csv", kml: "application/vnd.google-earth.kml+xml", gpx: "application/gpx+xml" };
var ENCSET = {}; ENC.forEach(function (p) { ENCSET[p] = 1; });
var HTMLSET = {}; HTML.forEach(function (p) { HTMLSET[p] = 1; });

function idb(modus, fn) {
  return new Promise(function (res) {
    var q = indexedDB.open("mawo-gate", 1);
    q.onupgradeneeded = function () { q.result.createObjectStore("k"); };
    q.onerror = function () { res(null); };
    q.onsuccess = function () { try { var t = q.result.transaction("k", modus); var r = fn(t.objectStore("k")); t.oncomplete = function () { q.result.close(); res(r && r.result || null); }; t.onerror = function () { q.result.close(); res(null); }; } catch (e) { res(null); } };
  });
}
function dbKey() { return idb("readonly", function (s) { return s.get("master"); }); }
function keyWeg() { return idb("readwrite", function (s) { s.clear(); }).then(function () { return caches.delete(C_APP); }); }
function pfad(url) { var u = String(url).split("#")[0].split("?")[0]; if (u.indexOf(BASIS) !== 0) return null; var p = decodeURIComponent(u.slice(BASIS.length)); return (p === "" || /\/$/.test(p)) ? p + "index.html" : p; }
function typ(p) { var m = /\.([a-z0-9]+)$/i.exec(p); return TYPEN[(m ? m[1] : "").toLowerCase()] || "application/octet-stream"; }
function entschluesseln(p, key, modus) {
  return fetch(BASIS + "enc/" + p + ".enc", { cache: modus || "no-cache" }).then(function (r) { if (!r.ok) throw new Error("enc " + r.status); return r.arrayBuffer(); })
    .then(function (b) { return crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(b, 0, 12) }, key, new Uint8Array(b, 12)); })
    .then(function (plain) { var t = typ(p); return new Response(plain, { status: 200, headers: { "Content-Type": t + (/^text|json|javascript|xml|svg/.test(t) ? "; charset=utf-8" : "") } }); });
}
function ablegen(name, url, r) { var k = r.clone(); return caches.open(name).then(function (c) { return c.put(url, k); }).catch(function () {}); }
function nein() { return new Response("Passwort nötig", { status: 401, headers: { "Content-Type": "text/plain; charset=utf-8" } }); }
function maske(p) { return fetch(BASIS + p, { cache: "no-cache" }).then(function (r) { if (r.ok) ablegen(C_OFFEN, BASIS + p, r); return r; }).catch(function () { return caches.match(BASIS + p, { cacheName: C_OFFEN }).then(function (h) { return h || caches.match(BASIS + HTML[0], { cacheName: C_OFFEN }); }); }); }
// Netz zuerst (höchstens 3 s), sonst gespeichert
function netzOderSpeicher(laden, name, url) {
  var net = laden().then(function (r) { ablegen(name, url, r); return r; });
  var spaet = new Promise(function (res) { setTimeout(function () { caches.match(url, { cacheName: name }).then(function (h) { if (h) res(h); }); }, 3000); });
  return Promise.race([net, spaet]).catch(function (err) { return caches.match(url, { cacheName: name }).then(function (h) { if (h) return h; throw err; }); });
}

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(C_OFFEN).then(function (c) { return Promise.all(HTML.concat(OFFEN).map(function (p) { return c.add(new Request(BASIS + p, { cache: "reload" })).catch(function () {}); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) {
      if (k === C_APP || k === C_OFFEN || k === C_DATEN) return false;
      if (k.indexOf(PRE) === 0) return true;
      return ALT.some(function (a) { return k.indexOf(a) === 0; });
    }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
// Nach der Anmeldung: alle App-Dateien entschlüsselt im Gerät ablegen (Offline-Betrieb)
self.addEventListener("message", function (e) {
  if (!e.data || e.data.t !== "warm") return;
  e.waitUntil(dbKey().then(function (key) {
    if (!key) return;
    return Promise.all(ENC.map(function (p) { return entschluesseln(p, key).then(function (r) { return ablegen(C_APP, BASIS + p, r); }).catch(function () {}); }));
  }));
});
self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var p = pfad(req.url);
  if (p === null || p.indexOf("enc/") === 0 || p === "key.json" || /(^|\/)sw\.js$/.test(p)) return;   // fremde Adressen, Schlüssel, Worker: nicht anfassen
  if (!ENCSET[p]) {
    // Offene Dateien (Symbole, Manifest, Daten der Abruf-Dienste): Netz zuerst, sonst gespeichert
    var name = OFFEN.indexOf(p) >= 0 ? C_OFFEN : C_DATEN;
    e.respondWith(netzOderSpeicher(function () { return fetch(req); }, name, req.url.split("#")[0]).catch(function () { return fetch(req); }));
    return;
  }
  e.respondWith(dbKey().then(function (key) {
    if (!key) return HTMLSET[p] ? maske(p) : nein();
    return netzOderSpeicher(function () { return entschluesseln(p, key); }, C_APP, BASIS + p).catch(function (err) {
      if (err && err.name === "OperationError") return keyWeg().then(function () { return HTMLSET[p] ? maske(p) : nein(); });   // Schlüssel passt nicht mehr → neu anmelden
      return HTMLSET[p] ? maske(p) : nein();
    });
  }));
});
