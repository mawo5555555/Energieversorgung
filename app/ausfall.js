/* Energie Brandenburg · Reiter „Ausfälle“: Stromausfälle in Europa auf einer Karte.
 * Daten: ../data/stromausfall.json (stündlich vom GitHub-Job, scripts/stromausfall.py).
 * Karte: Leaflet 1.9.4 (vendor/leaflet, wird erst beim Öffnen geladen), Kacheln OpenStreetMap (per CSS abgedunkelt). */
(function () {
  "use strict";
  function A() { return window.EnergieApp; }
  function F() { return window.Fmt; }
  var STUFE = [
    { n: "ruhig", f: "#3ddc84", t: "Keine Meldungen" },
    { n: "Meldungen", f: "#ffd23f", t: "Einzelne lokale Ausfälle oder Meldungen" },
    { n: "auffällig", f: "#ff9a3c", t: "Mehr Ausfälle als üblich" },
    { n: "großflächig", f: "#ff4d4d", t: "Großflächige Ausfälle wahrscheinlich" }
  ];
  var FARBE = { ungeplant: "#ff7a2f", geplant: "#4fb3ff", warnung: "#ff4d4d", kat: "#b48cff" };
  var QNAME = { ukpn: "UK Power Networks", npg: "Northern Powergrid", nged: "National Grid ED", nina: "NINA (BBK)", krisinfo: "Krisinformation.se" };
  var LQ = { ec: "Energy-Charts/ENTSO-E", elexon: "Elexon", ree: "Red Eléctrica", statnett: "Statnett" };
  var karte = null, ebenen = {}, sichtbar = { laender: true, ungeplant: true, geplant: false, warnung: true, kat: true, bahn: true, nacht: false, normal: false }, root = null, leafletLaedt = null, gebaut = false;

  function leaflet() {
    if (window.L && window.L.map) return Promise.resolve();
    if (leafletLaedt) return leafletLaedt;
    leafletLaedt = new Promise(function (ok, nein) {
      var css = document.createElement("link"); css.rel = "stylesheet"; css.href = "vendor/leaflet/leaflet.css"; document.head.appendChild(css);
      var s = document.createElement("script"); s.src = "vendor/leaflet/leaflet.js"; s.onload = ok; s.onerror = function () { leafletLaedt = null; nein(new Error("Leaflet nicht ladbar")); }; document.head.appendChild(s);
    });
    return leafletLaedt;
  }
  function esc(s) { return F().esc(s); }
  function zahl(v) { return v == null ? "–" : Number(v).toLocaleString("de-DE"); }
  function zeit(iso) { if (!iso) return "–"; var d = new Date(iso.length === 17 ? iso.replace("Z", ":00Z") : iso); return isNaN(d) ? "–" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }); }
  function alter(iso) { return F().alter(Date.parse(iso)); }

  function bauen(s) {
    root = s;
    s.innerHTML =
      '<h2 class="st">Ausfälle</h2><p class="unter st">Stromausfälle in Europa · Netzbetreiber, Warnungen und Lagebild je Land.</p>' +
      '<section class="kachel st af-live" id="af-live" aria-live="polite"><p class="meta">Live-Werte laden …</p></section>' +
      '<div class="af-chips st" id="af-chips"></div>' +
      '<section class="kachel af-karte-k st"><div class="af-karte" id="af-karte" role="region" aria-label="Karte der Stromausfälle in Europa"><div class="af-lade">Karte lädt …</div></div>' +
      '<div class="af-filter" id="af-filter" role="group" aria-label="Ebenen"></div><div class="af-legende" id="af-legende"></div></section>' +
      '<div class="abschnitt st">Stromverbrauch je Land</div><section class="kachel st" id="af-last"></section>' +
      '<div class="abschnitt st">Ungeplante Kraftwerksausfälle</div><section class="kachel st" id="af-kwa"></section>' +
      '<div class="abschnitt st">Kraftwerke und Import</div><section class="kachel st" id="af-kw"></section>' +
      '<div class="abschnitt st">Bahn: Zugausfälle an Großbahnhöfen</div><section class="kachel st" id="af-bahn"></section>' +
      '<div class="abschnitt st">Länder</div><div class="zeilen st af-laender" id="af-laender"></div>' +
      '<div class="abschnitt st">Größte Ausfälle mit Ort</div><div class="kachel st" id="af-gross"></div>' +
      '<div class="abschnitt st">Quellen</div><div class="kachel st" id="af-quellen"></div>';
    var f = s.querySelector("#af-filter");
    [["laender", "Länder-Lage"], ["ungeplant", "Störungen"], ["geplant", "Geplant"], ["warnung", "Warnungen"], ["kat", "Unwetter/Katastrophen"], ["bahn", "Bahn"], ["nacht", "Satellit: Nachtlicht"], ["normal", "Satellit: normal"]].forEach(function (x) {
      var b = document.createElement("button"); b.type = "button"; b.className = "af-chip-btn"; b.setAttribute("data-e", x[0]); b.setAttribute("aria-pressed", String(sichtbar[x[0]]));
      b.innerHTML = '<i style="background:' + (x[0] === "laender" ? STUFE[2].f : FARBE[x[0]] || "#e8e3a0") + '"></i>' + x[1];
      b.addEventListener("click", function () { sichtbar[x[0]] = !sichtbar[x[0]]; b.setAttribute("aria-pressed", String(sichtbar[x[0]])); A().log("bedienung", "Ausfälle: Ebene " + x[1] + (sichtbar[x[0]] ? " an" : " aus")); ebenenSetzen(); });
      f.appendChild(b);
    });
    s.querySelector("#af-legende").innerHTML = STUFE.map(function (x) { return '<span><i style="background:' + x.f + '"></i>' + x.n + "</span>"; }).join("") +
      '<span><i class="pkt" style="background:' + FARBE.ungeplant + '"></i>Störung (Größe = Kunden)</span><span><i class="pkt" style="background:' + FARBE.geplant + '"></i>geplant</span>';
    gebaut = true;
  }


  /* ============================== Live (im Browser, alle 15 s) ============================== */
  var haWarte = null, liveT = null, liveDaten = { gb: null, es: null, uk: null }, liveZeit = {};
  function j(u) { return fetch(u, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  function isoMin(d) { return d.toISOString().slice(0, 19) + "Z"; }
  function liveHolen(alles) {
    var jetzt = new Date(), p = [];
    p.push(j("https://data.elexon.co.uk/bmrs/api/v1/system/frequency?from=" + isoMin(new Date(jetzt - 15 * 60000)) + "&to=" + isoMin(jetzt) + "&format=json").then(function (d) {
      liveDaten.gb = (d.data || []).map(function (x) { return [Date.parse(x.measurementTime), x.frequency]; }); liveZeit.gb = Date.now();
    }).catch(function (e) { liveDaten.gbF = e.message; }));
    if (alles || !liveZeit.es || Date.now() - liveZeit.es > 4 * 60000) {
      var a = new Date(jetzt - 3 * 3600000), b = new Date(+jetzt + 3 * 3600000); // REE liest Ortszeit: Fenster großzügig
      var f = function (d) { return d.toISOString().slice(0, 16); };
      p.push(j("https://apidatos.ree.es/es/datos/demanda/demanda-tiempo-real?start_date=" + f(a) + "&end_date=" + f(b) + "&time_trunc=hour").then(function (d) {
        var r = {}; (d.included || []).forEach(function (x) { r[x.type] = x.attributes.values; });
        var real = r.Real || [], prev = {}; (r.Prevista || []).forEach(function (v) { prev[v.datetime.slice(0, 16)] = v.value; });
        var l = real.filter(function (v) { return prev[v.datetime.slice(0, 16)]; }).pop();
        liveDaten.es = l ? { mw: l.value, prev: prev[l.datetime.slice(0, 16)], t: Date.parse(l.datetime), reihe: real.map(function (v) { return v.value; }) } : null; liveZeit.es = Date.now();
      }).catch(function (e) { liveDaten.esF = e.message; }));
    }
    if (alles || !liveZeit.uk || Date.now() - liveZeit.uk > 2 * 60000) {
      p.push(j("https://ukpowernetworks.opendatasoft.com/api/explore/v2.1/catalog/datasets/ukpn-live-faults/records?select=count(*)%20as%20n,sum(nocustomeraffected)%20as%20k&where=powercuttype%3D%22Unplanned%22%20and%20restoreddatetime%20is%20null").then(function (d) {
        var x = (d.results || [])[0] || {}; liveDaten.uk = { n: x.n || 0, k: x.k || 0 }; liveZeit.uk = Date.now();
      }).catch(function (e) { liveDaten.ukF = e.message; }));
    }
    return Promise.all(p).then(liveZeigen);
  }
  function spark(werte, lo, hi, farbe) {
    werte = werte.filter(function (v) { return v != null && isFinite(v); }); if (werte.length < 2) return "";
    var mn = lo != null ? Math.min(lo, Math.min.apply(null, werte)) : Math.min.apply(null, werte), mx = hi != null ? Math.max(hi, Math.max.apply(null, werte)) : Math.max.apply(null, werte); if (mx === mn) mx = mn + 1;
    var d = werte.map(function (v, i) { return (i ? "L" : "M") + (i / (werte.length - 1) * 200).toFixed(1) + " " + (28 - (v - mn) / (mx - mn) * 26).toFixed(1); }).join(" ");
    return '<svg class="af-spark" viewBox="0 0 200 30" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" fill="none" stroke="' + farbe + '" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>';
  }
  function fStufe(abwMhz) { return { gruen: "gut", gelb: "warn", rot: "schlecht", grau: "" }[window.Schwellen.freqStufe(abwMhz)]; }
  function kachelLive(k, titel, wert, unter, extra) { return '<div class="af-live-k ' + k + '"><span class="af-live-t">' + esc(titel) + '</span><b>' + wert + '</b><small>' + unter + '</small>' + (extra || "") + "</div>"; }
  function liveZeigen() {
    var el = root && root.querySelector("#af-live"); if (!el) return;
    var h = [], alarm = [];
    // Deutschland / Kontinent: Home Assistant (live) oder Datenabruf
    var HA = window.HAVerbindung, haF = null, eigene = [];
    if (HA && HA.status === "verbunden") {
      var rid = HA.ref && (HA.ref.live || HA.ref.mittel), z = rid && HA.zustand[rid]; if (z && isFinite(parseFloat(z.state))) haF = parseFloat(z.state);
      var zn = HA.ref && HA.ref.nord && HA.zustand[HA.ref.nord]; if (zn && isFinite(parseFloat(zn.state))) liveDaten.nordHA = parseFloat(zn.state);
      (HA.quellen || []).forEach(function (q) { var s = HA.zustand[q.id]; var v = s && parseFloat(s.state); if (q.an && isFinite(v) && v > 40) eigene.push(v); });
    }
    var fq = A().daten.frequenz, SW = window.Schwellen, dateiFrisch = SW.freqFrisch(fq), dHz = haF || (eigene.length ? eigene.reduce(function (a, b) { return a + b; }, 0) / eigene.length : null) || (fq && fq.hz);
    if (dHz) {
      var ab = Math.round(Math.abs(dHz - 50) * 1000), istDatei = !haF && !eigene.length, bewertet = !istDatei || dateiFrisch;
      var quelle = haF ? (HA.ref.live ? "live über Home Assistant (alle 10 s)" : "über Home Assistant (Energy-Charts, 1 min)") : eigene.length ? "live, " + eigene.length + " eigene Messpunkte" : "Einzelwert von " + SW.uhrzeit(SW.freqZeit(fq)) + " Uhr" + (dateiFrisch ? "" : " (älter als 15 min, nicht bewertet)");
      h.push(kachelLive(bewertet ? fStufe(ab) : "", "Netzfrequenz Deutschland/Kontinent", dHz.toLocaleString("de-DE", { minimumFractionDigits: 3 }) + " Hz", esc(quelle) + " · " + (dHz >= 50 ? "+" : "−") + ab + " mHz"));
      if (bewertet && ab >= SW.freq.rot) alarm.push("Kontinent " + ab + " mHz");
    }
    if (liveDaten.nordHA) { var an = Math.round(Math.abs(liveDaten.nordHA - 50) * 1000); h.push(kachelLive(fStufe(an), "Netzfrequenz Nordeuropa", liveDaten.nordHA.toLocaleString("de-DE", { minimumFractionDigits: 3 }) + " Hz", "Statnett über Home Assistant · " + (liveDaten.nordHA >= 50 ? "+" : "−") + an + " mHz")); if (an >= window.Schwellen.freq.rot) alarm.push("Nordeuropa " + an + " mHz"); }
    var gb = liveDaten.gb;
    if (gb && gb.length) {
      var w = gb.map(function (x) { return x[1]; }), last = w[w.length - 1], mx = Math.max.apply(null, w.map(function (v) { return Math.abs(v - 50); }));
      h.push(kachelLive(mx < 0.2 ? "gut" : mx < 0.4 ? "warn" : "schlecht", "Netzfrequenz Großbritannien", last.toLocaleString("de-DE", { minimumFractionDigits: 3 }) + " Hz", "Elexon, 15-s-Werte · größte Abweichung 15 min: " + Math.round(mx * 1000) + " mHz · " + alter(new Date(gb[gb.length - 1][0]).toISOString()), spark(w, 49.8, 50.2, "#4fb3ff")));
      if (mx >= 0.4) alarm.push("Großbritannien " + Math.round(mx * 1000) + " mHz");
    } else h.push(kachelLive("", "Netzfrequenz Großbritannien", "–", esc(liveDaten.gbF || "lädt …")));
    var es = liveDaten.es;
    if (es) {
      var ab2 = (es.mw / es.prev - 1) * 100;
      h.push(kachelLive(ab2 <= -15 ? "schlecht" : ab2 <= -7 ? "warn" : "gut", "Verbrauch Spanien", zahl(Math.round(es.mw)) + " MW", (ab2 > 0 ? "+" : "") + ab2.toFixed(1).replace(".", ",") + " % ggü. Vorhersage · Red Eléctrica · " + zeit(new Date(es.t).toISOString()), spark(es.reihe, null, null, "#ff9a3c")));
      if (ab2 <= -15) alarm.push("Spanien Verbrauch " + ab2.toFixed(0) + " %");
    }
    var uk = liveDaten.uk;
    if (uk) h.push(kachelLive(uk.k > 20000 ? "schlecht" : uk.k > 2000 ? "warn" : "gut", "Störungen London/Südengland", zahl(uk.n), zahl(uk.k) + " Kunden ohne Strom · UK Power Networks live"));
    var Lst = d0() && d0().last || {};
    // gleiche Regel wie ampel() im Skript: frischer Wert, Einbruch gegen Trend; große Einbrüche zählen (nicht mehr als „unsicher“ verworfen)
    var schlimm = Object.keys(Lst).filter(function (k) { var x = Lst[k]; if (k.charAt(0) === "_" || !x || x.unsicher || (x.alter_min || 0) > 360) return false; var s = x.sprung != null ? x.sprung : x.abw; return s != null && (s <= -Math.max(15, 3 * (x.rauschen || 0)) || (x.einbruch && s <= -10)); });
    if (schlimm.length) alarm.push("Verbrauchseinbruch: " + schlimm.join(", "));
    el.innerHTML = (alarm.length ? '<div class="af-alarm" role="alert"><b>Mögliche Großstörung</b><span>' + esc(alarm.join(" · ")) + "</span></div>" : "") + '<div class="af-live-g">' + h.join("") + "</div>" +
      '<p class="meta af-live-fuss"><span class="af-live-punkt" aria-hidden="true"></span>Live, alle 15 Sekunden · zuletzt ' + new Date().toLocaleTimeString("de-DE") + (HA && HA.status === "verbunden" ? "" : " · Deutschland sekundengenau: Home Assistant unter Strom → Meine Messpunkte verbinden") + "</p>";
    // erneut melden, sobald sich der Alarminhalt ändert; ohne Alarm zurücksetzen
    var akey = alarm.join(" · ");
    if (alarm.length && liveDaten.gemeldet !== akey) { liveDaten.gemeldet = akey; A().log("info", "Ausfälle Live-Alarm: " + akey); A().toast("Achtung: " + alarm[0]); }
    if (!alarm.length) liveDaten.gemeldet = null;
  }
  function d0() { return A().daten.stromausfall; }
  function liveStart() {
    if (liveT) return; liveHolen(true);
    liveT = setInterval(function () {
      if (document.hidden || !root || root.hidden) { clearInterval(liveT); liveT = null; return; }
      liveHolen(false);
    }, 15000);
  }
  if (window.HAVerbindung) window.HAVerbindung.beiAenderung(function () { if (!gebaut || !root || root.hidden || haWarte) return; haWarte = setTimeout(function () { haWarte = null; liveZeigen(); }, 1000); });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && root && !root.hidden && gebaut) liveStart(); });

  function daten() { return A().daten.stromausfall; }

  function laden() {
    return A().sicher(["stromausfall", "frequenz"]).then(render);
  }

  function render() {
    if (!gebaut) return;
    liveStart();
    var d = daten();
    if (!d) { root.querySelector("#af-karte").innerHTML = '<div class="af-lade">Noch keine Ausfalldaten. Der stündliche Abruf legt sie an.</div>'; return; }
    chips(d); lastListe(d); kwAusfall(d); kwListe(d); bahnListe(d); laenderListe(d); gross(d); quellen(d);
    leaflet().then(function () { karteBauen(d); }).catch(function (e) { A().log("fehler", e.message); root.querySelector("#af-karte").innerHTML = '<div class="af-lade">Karte nicht ladbar (offline?). Liste unten gilt trotzdem.</div>'; });
  }

  function chips(d) {
    var L = d.laender || {}, codes = Object.keys(L);
    var gelb = codes.filter(function (c) { return L[c].stufe >= 2; });
    var kunden = (d.punkte || []).filter(function (p) { return !p.g; }).reduce(function (a, p) { return a + (p.k || 0); }, 0);
    var stoer = (d.punkte || []).filter(function (p) { return !p.g; }).length;
    var fq = A().daten.frequenz, hz = fq && fq.hz != null && window.Schwellen.freqFrisch(fq) ? fq.hz : null, dv = hz ? Math.abs(hz - 50) : null;
    var h = [];
    if ((d.quellen_alarm || []).length) h.push(chip("schlecht", d.quellen_alarm.length + " europäische Quellen antworten nicht", "Gleichzeitig ausgefallen: " + d.quellen_alarm.join(", ") + ". Das kann auf einen Großausfall hindeuten."));
    h.push(chip(gelb.length ? "warn" : "gut", gelb.length ? gelb.length + " Länder auffällig" : "Europa ruhig", gelb.map(function (c) { return L[c].name; }).join(", ") || "keine Häufung"));
    h.push(chip(stoer ? "" : "gut", zahl(stoer) + " Störungen mit Ort", zahl(kunden) + " Kunden ohne Strom (nur Gebiete mit offenen Daten)"));
    var fz = [];
    if (hz) fz.push({ name: "Kontinent", hz: hz, abw: Math.round(dv * 1000) });
    var fr = d.frequenz || {};
    ["GB", "NORD"].forEach(function (k) { if (fr[k]) fz.push({ name: k === "GB" ? "Großbritannien" : "Nordeuropa", hz: fr[k].hz, abw: fr[k].abw_mhz }); });
    if (fz.length) {
      // Normalband: Kontinent und Nordeuropa laut gemeinsamer Tabelle (gelb ab 100 mHz), GB ±200 mHz (kleineres Netz schwankt mehr)
      var grenze = { Kontinent: window.Schwellen.freq.gelb, "Großbritannien": 200, Nordeuropa: window.Schwellen.freq.gelb };
      var rel = Math.max.apply(null, fz.map(function (f) { return f.abw / grenze[f.name]; })), mx = Math.max.apply(null, fz.map(function (f) { return f.abw; }));
      h.push(chip(rel < 1 ? "gut" : rel < 2 ? "warn" : "schlecht", rel < 1 ? "Netzfrequenz stabil" : "Frequenzabweichung " + mx + " mHz", fz.map(function (f) { return f.name + " " + f.hz.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 3 }); }).join(" · ")));
    }
    var altMin = (Date.now() - Date.parse(d.stand)) / 60000, veraltet = altMin * 60000 > window.Schwellen.ausfallVeraltet;
    h.push(chip(veraltet ? "schlecht" : "", "Stand " + zeit(d.stand), veraltet ? alter(d.stand) + " – Lagebild veraltet (Abruf hängt oder Server weg)" : alter(d.stand)));
    if ((d.veraltet || []).length) h.push(chip("warn", d.veraltet.length + " Länder ohne frische Verbrauchswerte", "Älter als 6 h, nicht bewertet: " + d.veraltet.join(", ")));
    root.querySelector("#af-chips").innerHTML = h.join("");
  }
  function chip(k, t, u) { return '<div class="af-chip ' + k + '"><b>' + esc(t) + "</b><small>" + esc(u) + "</small></div>"; }

  function laenderListe(d) {
    var L = d.laender || {};
    var codes = Object.keys(L).sort(function (a, b) { return (L[b].stufe - L[a].stufe) || ((L[b].news || 0) - (L[a].news || 0)) || L[a].name.localeCompare(L[b].name); });
    var el = root.querySelector("#af-laender");
    el.innerHTML = codes.map(function (c) {
      var x = L[c], st = STUFE[x.stufe] || STUFE[0], teile = [];
      if (x.punkte) teile.push(zahl(x.punkte) + " Störungen mit Ort" + (x.kunden ? ", " + zahl(x.kunden) + " Kunden" : ""));
      if (x.warnungen) teile.push(x.warnungen + " amtl. Warnung" + (x.warnungen > 1 ? "en" : ""));
      if (x.last && x.last.abw != null) teile.push("Verbrauch " + (x.last.abw > 0 ? "+" : "") + x.last.abw.toLocaleString("de-DE") + " % ggü. üblich");
      if (x.social) teile.push(x.social + " Mastodon-Beiträge");
      if (x.news != null) teile.push(x.news + " Meldung" + (x.news === 1 ? "" : "en") + " in 24 h" + (x.basis != null ? " (üblich " + x.basis + ")" : ""));
      if (x.verkehr && x.verkehr.abw != null) teile.push("Internetverkehr " + (x.verkehr.abw > 0 ? "+" : "") + x.verkehr.abw + " % ggü. üblich");
      if (x.verkehr && x.verkehr.anomalie) teile.push("Cloudflare meldet Verkehrseinbruch");
      if (x.cf) teile.push(x.cf + " laufender Ausfall laut Cloudflare (Ursache Strom)");
      if (x.ioda) teile.push("Internetausfall-Wert " + zahl(x.ioda));
      if (x.stufe && (x.gruende || []).length) teile.unshift("Grund: " + x.gruende.join(" + "));
      return '<details class="af-land" data-land="' + c + '"><summary class="zeile"><span class="af-punkt" style="background:' + st.f + '"></span><span class="z-t">' + esc(x.name) + " <em>" + esc(st.n) + "</em><small>" + esc(teile.join(" · ") || "keine Meldungen") + "</small></span></summary>" +
        '<div class="af-news">' + ((x.top || []).length ? (x.top || []).map(function (n) { return '<a href="' + esc(n.u) + '" target="_blank" rel="noopener noreferrer">' + esc(n.t) + "<small>" + esc(n.s) + " · " + zeit(n.z) + "</small></a>"; }).join("") : '<p class="meta">Keine Schlagzeilen in den letzten 24 Stunden.</p>') +
        '<button type="button" class="knopf af-zoom" data-land="' + c + '">Auf der Karte zeigen</button></div></details>';
    }).join("");
    [].forEach.call(el.querySelectorAll(".af-zoom"), function (b) { b.addEventListener("click", function () { var x = L[b.getAttribute("data-land")]; if (karte && x) { karte.flyTo([x.la, x.lo], 6, { duration: A().reduce ? 0 : 1.2 }); root.querySelector("#af-karte").scrollIntoView({ behavior: A().reduce ? "auto" : "smooth", block: "center" }); } }); });
    [].forEach.call(el.querySelectorAll("details"), function (dt) { dt.addEventListener("toggle", function () { if (dt.open) A().log("bedienung", "Ausfälle: Land " + dt.getAttribute("data-land")); }); });
  }

  function lastListe(d) {
    var L = d.last || {}, Ld = d.laender || {};
    var rows = Object.keys(L).filter(function (k) { return k.charAt(0) !== "_" && L[k].abw != null; }).sort(function (a, b) { return L[a].abw - L[b].abw; });
    var el = root.querySelector("#af-last");
    if (!rows.length) { el.innerHTML = '<p class="leer">Noch keine Verbrauchsdaten.</p>'; return; }
    el.innerHTML = '<div class="af-last">' + rows.map(function (k, i) {
      var x = L[k], a = Math.max(-40, Math.min(20, x.abw)), breite = Math.abs(a) / 60 * 100, links = a < 0 ? (40 + a) / 60 * 100 : 40 / 60 * 100;
      var sp = x.sprung != null ? x.sprung : x.abw, rs = x.rauschen || 0;
      var kl = x.unsicher || rs > 20 ? "ok" : sp <= -Math.max(30, 4 * rs) ? "rot" : sp <= -Math.max(15, 3 * rs) ? "orange" : sp <= -Math.max(8, 2 * rs) ? "gelb" : "ok";
      return '<div class="af-lz" style="--i:' + i + '" title="' + esc((LQ[x.q] || x.q) + " · " + zeit(x.zeit) + (x.basis ? " · Vergleich: " + x.basis : " · Vergleich: gleiche Uhrzeit vor 7 Tagen") + (x.trend != null ? " · Tagestrend " + x.trend + " %, Einbruch " + x.sprung + " %" : "") + (x.unsicher || rs > 20 ? " · Daten unsicher" : "")) + '"><span class="af-ln">' + esc((Ld[k] && Ld[k].name) || k) + '</span><span class="af-lb"><i class="null"></i><i class="balken ' + kl + '" style="left:' + links.toFixed(1) + "%;width:" + breite.toFixed(1) + '%"></i></span><span class="af-lw ' + kl + '">' + (x.abw > 0 ? "+" : "") + x.abw.toLocaleString("de-DE") + " %" + (x.unsicher || rs > 20 ? "?" : "") + "</span></div>";
    }).join("") + '</div><p class="meta">Aktueller Verbrauch gegenüber derselben Uhrzeit vor einer Woche (Spanien: gegen die Vorhersage von Red Eléctrica). Gefärbt wird nur ein plötzlicher Einbruch gegenüber dem eigenen Tagestrend, denn Wetter und Feiertage verschieben das Niveau über den ganzen Tag. Länder mit stark schwankenden Daten sind mit ? markiert und zählen nicht. Messwerte kommen je nach Land 5 Minuten bis einige Stunden verzögert.</p>';
  }

  /* Ungeplant ausgefallene Kraftwerksleistung je Land (ENTSO-E, Dokument A80, Geschäftsart A54): Summe, Balken, größte Blöcke */
  function kwAusfall(d) {
    var el = root.querySelector("#af-kwa"); if (!el) return;
    var kw = d.kraftwerksausfall || {}, Ld = d.laender || {};
    var gw = function (v) { return (v / 1000).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + " GW"; };
    var mw = function (v) { return Math.round(v).toLocaleString("de-DE") + " MW"; };
    var liste = Object.keys(kw).filter(function (c) { return kw[c] && kw[c].mw >= 0; }).sort(function (a, b) { return kw[b].mw - kw[a].mw; });
    var qs = (d.quellen || []).filter(function (q) { return q.id === "entsoe"; })[0];
    if (!liste.length) { el.innerHTML = '<p class="leer">' + (qs && !qs.ok ? "ENTSO-E gerade nicht erreichbar: " + esc(qs.fehler || "") : "Noch keine Kraftwerksdaten von ENTSO-E.") + "</p>"; return; }
    var name = function (c) { return esc((Ld[c] && Ld[c].name) || c); };
    var max = Math.max.apply(null, liste.map(function (c) { return kw[c].mw; })) || 1;
    var de = kw.DE;
    var h = de ? '<div class="af-kwa-kopf"><div class="af-kwa-gross">' + gw(de.mw) + '</div><div class="af-kwa-text"><b>Deutschland</b>: ' + de.bloecke + (de.bloecke === 1 ? " Block" : " Blöcke") + ' gerade ungeplant nicht verfügbar</div></div>' : "";
    h += '<div class="af-last">' + liste.map(function (c, i) {
      return '<div class="af-lz" style="--i:' + i + '"><span class="af-ln">' + name(c) + '</span><span class="af-lb"><i class="balken" style="left:0;width:' + Math.max(2, kw[c].mw / max * 100).toFixed(1) + '%"></i></span><span class="af-lw">' + gw(kw[c].mw) + "</span></div>";
    }).join("") + "</div>";
    h += liste.filter(function (c) { return (kw[c].top || []).length; }).map(function (c, i) {
      var t = kw[c].top, rows = t.map(function (b) { return "<tr><td>" + esc(b.name || "unbekannt") + '</td><td class="zahl">' + mw(b.mw) + "</td></tr>"; }).join("");
      return "<details class=\"af-kwa-det\"" + (c === "DE" ? " open" : "") + "><summary>Größte Blöcke " + name(c) + " (" + kw[c].bloecke + ")</summary><table class=\"af-kwa-tab\"><tbody>" + rows + "</tbody></table></details>";
    }).join("");
    h += '<p class="meta">Quelle: ENTSO-E Transparency Platform (ungeplante Nichtverfügbarkeit von Erzeugungseinheiten, vom Betreiber gemeldet, Stand ' + (d.stand ? zeit(d.stand) : "?") + '). Gezeigt wird die ausgefallene Leistung je Land, bei Teilausfällen nur der fehlende Anteil. Lageinfo ohne eigene Ampel: Fallen große Blöcke aus, wird es bei Dunkelflaute und Spitzenlast enger (eigene Einordnung).</p>';
    el.innerHTML = h;
  }

  function kwListe(d) {
    var el = root.querySelector("#af-kw"), L = d.last || {}, Ld = d.laender || {}, kw = d.kraftwerksausfall || {};
    var gw = function (v) { return (v / 1000).toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).replace("-", "−") + " GW"; };
    var laender = ["DE", "FR", "PL", "CZ", "AT", "NL", "BE", "DK", "CH"].filter(function (c) { return L[c] && L[c].erz; });
    if (!laender.length) { el.innerHTML = '<p class="leer">Noch keine Erzeugungsdaten.</p>'; return; }
    var zelle = function (v, ue, umgekehrt) {
      if (v == null) return "<td>–</td>";
      var diff = ue != null ? v - ue : null, kl = "";
      if (diff != null && Math.abs(ue || 0) > 300) { var rel = diff / Math.max(1000, Math.abs(ue)); kl = rel > 0.5 ? "rot" : rel > 0.25 ? "orange" : ""; }
      return '<td class="' + kl + '" title="' + (ue != null ? "üblich um diese Uhrzeit: " + gw(ue) : "") + '">' + gw(v) + (diff != null ? '<small> ' + (diff >= 0 ? "+" : "−") + gw(Math.abs(diff)) + "</small>" : "") + "</td>";
    };
    var h = '<table class="af-kw"><thead><tr><th>Land</th><th>Kohle</th><th>Gas</th><th>Import (+) / Export (−)</th></tr></thead><tbody>' + laender.map(function (c) {
      var e = L[c].erz;
      return "<tr><th>" + esc((Ld[c] && Ld[c].name) || c) + "</th>" + zelle(e.kohle, e.kohle_ueblich) + zelle(e.gas, e.gas_ueblich) + zelle(e.saldo, e.saldo_ueblich) + "</tr>";
    }).join("") + "</tbody></table>";
    var kl = Object.keys(kw).filter(function (c) { return kw[c].mw > 0; }).sort(function (a, b) { return kw[b].mw - kw[a].mw; });
    h += kl.length ? '<p class="meta"><b>Ungeplant ausgefallene Kraftwerke (ENTSO-E):</b> ' + kl.map(function (c) { return esc((Ld[c] && Ld[c].name) || c) + " " + gw(kw[c].mw) + " (" + kw[c].bloecke + " Blöcke)"; }).join(" · ") + "</p>"
      : '<p class="meta">Ungeplante Kraftwerksausfälle (ENTSO-E) erscheinen hier, sobald der ENTSO-E-Schlüssel freigeschaltet ist.</p>';
    h += '<p class="meta">Jetzt gegenüber derselben Uhrzeit der letzten 7 Tage (Energy-Charts, Daten ENTSO-E). Laufen deutlich mehr Kohle- und Gaskraftwerke als üblich oder steigt der Import stark, ist Strom knapp. Orange/rot: mehr als 25 %/50 % über üblich.</p>';
    el.innerHTML = h;
  }

  function bahnListe(d) {
    var el = root.querySelector("#af-bahn"), b = (d.bahn || []).filter(function (x) { return x.n; }).sort(function (a, c) { return (c.quote || 0) - (a.quote || 0); });
    if (!b.length) { el.innerHTML = '<p class="leer">Noch keine Bahndaten.</p>'; return; }
    var hoch = b.filter(function (x) { return x.n >= 8 && x.quote >= 40; }).length;
    el.innerHTML = '<div class="af-last">' + b.map(function (x, i) {
      var q = x.quote || 0, kl = q >= 40 ? "rot" : q >= 20 ? "orange" : q >= 10 ? "gelb" : "ok";
      return '<div class="af-lz" style="--i:' + i + '" title="' + esc(x.aus + " von " + x.n + " Abfahrten fallen aus" + (x.stoerungen ? ", " + x.stoerungen + " Störungsmeldung(en)" : "")) + '"><span class="af-ln">' + esc(x.name.replace(/ Hbf$/, "")) + '</span><span class="af-lb"><i class="balken ' + kl + '" style="left:0;width:' + Math.max(1, Math.min(100, q)).toFixed(1) + '%"></i></span><span class="af-lw ' + kl + '">' + q + " %</span></div>";
    }).join("") + '</div><p class="meta">Anteil ausgefallener Abfahrten (letzte 30 bis nächste 60 Minuten), Deutsche Bahn OpenBoards, stündlich. ' + (hoch >= 3 ? "<b>An " + hoch + " Bahnhöfen fallen gleichzeitig viele Züge aus. Das kann auf großflächige Strom- oder Stellwerksausfälle hindeuten.</b>" : "Fallen an mehreren Bahnhöfen gleichzeitig viele Züge aus, kann das auf großflächige Strom- oder Stellwerksausfälle hindeuten.") + "</p>";
  }

  function gross(d) {
    var p = (d.punkte || []).filter(function (x) { return !x.g && x.k; }).slice().sort(function (a, b) { return b.k - a.k; }).slice(0, 8);
    var w = d.warnungen || [];
    var h = w.map(function (x) { return '<div class="af-zeile warn"><b>Amtliche Warnung</b><span>' + esc(x.t) + "</span><small>" + zeit(x.s) + "</small></div>"; }).join("");
    h += p.map(function (x) { return '<div class="af-zeile"><b>' + zahl(x.k) + " Kunden</b><span>" + esc((x.o ? x.o + " · " : "") + (QNAME[x.q] || x.q)) + "</span><small>seit " + zeit(x.s) + (x.e ? " · voraussichtlich bis " + zeit(x.e) : "") + "</small></div>"; }).join("");
    root.querySelector("#af-gross").innerHTML = h || '<p class="leer">Gerade keine größeren Störungen mit Ortsangabe.</p>';
  }

  function quellen(d) {
    var q = d.quellen || [];
    root.querySelector("#af-quellen").innerHTML = '<ul class="plain af-q">' + q.map(function (x) {
      return '<li><span class="af-punkt" style="background:' + (x.ok ? "#3ddc84" : "#ff4d4d") + '"></span><a href="' + esc(x.link) + '" target="_blank" rel="noopener noreferrer">' + esc(x.name) + "</a> <small>" + (x.ok ? (x.n != null ? zahl(x.n) + " Einträge" : "ok") + (x.hinweis ? " · " + esc(x.hinweis) : "") : "Fehler: " + esc(x.fehler)) + "</small></li>";
    }).join("") + "</ul>" +
      '<p class="meta">' + esc(d.hinweis || "") + " Ausfälle werden auf drei Wegen erkannt: gemessen (Stromverbrauch je Land, Netzfrequenz je Synchrongebiet), gemeldet (Netzbetreiber, Behörden) und berichtet (Nachrichten, Mastodon). Offene Live-Daten mit genauem Ort veröffentlichen in Europa bisher nur britische Netzbetreiber; Netzbetreiber auf dem Festland (auch E.DIS) bieten keine offene Schnittstelle. Nachrichten zählen nur Schlagzeilen aus Medien des jeweiligen Landes mit dem Suchwort im Titel; „üblich“ ist der Median der letzten 7 Tage. Karte © OpenStreetMap-Mitwirkende. Postleitzahlen-Orte: postcodes.io (OGL). Ohne Gewähr.</p>";
  }

  function karteBauen(d) {
    var box = root.querySelector("#af-karte");
    if (!karte) {
      box.innerHTML = "";
      karte = L.map(box, { zoomControl: true, scrollWheelZoom: false, worldCopyJump: false, minZoom: 3, maxBounds: [[25, -40], [75, 60]], attributionControl: true }).setView([52, 12], 4);
      var kacheln = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, className: "af-kacheln", attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap-Mitwirkende</a>' }).addTo(karte);
      var gemeldet = false; kacheln.on("tileerror", function () { if (!gemeldet) { gemeldet = true; A().log("fehler", "Kartenkacheln nicht ladbar (offline?)"); } });
      A().log("info", "Ausfall-Karte gebaut");
    }
    setTimeout(function () { karte.invalidateSize(); }, 60);
    Object.keys(ebenen).forEach(function (k) { karte.removeLayer(ebenen[k]); });
    ebenen = { nacht: nachtEbene(), normal: L.tileLayer("https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png", { maxNativeZoom: 8, maxZoom: 18, opacity: 0.9, attribution: "NASA Black Marble 2016 (GIBS)" }), laender: L.layerGroup(), ungeplant: L.layerGroup(), geplant: L.layerGroup(), warnung: L.layerGroup(), kat: L.layerGroup(), bahn: L.layerGroup() };
    var Ld = d.laender || {};
    Object.keys(Ld).forEach(function (c) {
      var x = Ld[c], st = STUFE[x.stufe] || STUFE[0];
      var r = x.stufe ? 9 + Math.min(16, Math.sqrt(x.news || 0) * 2.2) : 6;
      var m = L.circleMarker([x.la, x.lo], { radius: r, color: st.f, weight: x.stufe ? 1.5 : 1, fillColor: st.f, fillOpacity: x.stufe ? 0.28 : 0.08, opacity: x.stufe ? 0.9 : 0.35, className: x.stufe >= 2 ? "af-puls" : "" });
      m.bindPopup('<b>' + esc(x.name) + "</b> · " + esc(st.n) + "<br>" + esc(st.t) +
        (x.punkte ? "<br>" + zahl(x.punkte) + " Störungen mit Ort, " + zahl(x.kunden) + " Kunden" : "") +
        (x.last && x.last.abw != null ? "<br>Verbrauch " + (x.last.abw > 0 ? "+" : "") + x.last.abw.toLocaleString("de-DE") + " % ggü. üblich (" + zahl(x.last.mw) + " MW)" : "") +
        (x.news != null ? "<br>" + x.news + " Meldungen in 24 h" + (x.basis != null ? " (üblich " + x.basis + ")" : "") : "") +
        ((x.top || [])[0] ? '<br><a href="' + esc(x.top[0].u) + '" target="_blank" rel="noopener noreferrer">' + esc(x.top[0].t) + "</a>" : ""));
      m.bindTooltip(esc(x.name) + ": " + esc(st.n), { direction: "top" });
      ebenen.laender.addLayer(m);
    });
    (d.punkte || []).forEach(function (p) {
      var ziel = p.g ? ebenen.geplant : ebenen.ungeplant;
      var r = 3 + Math.min(14, Math.sqrt(p.k || 1) * 0.6);
      var m = L.circleMarker([p.la, p.lo], { radius: r, color: p.g ? FARBE.geplant : FARBE.ungeplant, weight: 1, fillOpacity: 0.65, fillColor: p.g ? FARBE.geplant : FARBE.ungeplant });
      m.bindPopup("<b>" + (p.g ? "Geplante Abschaltung" : "Störung") + "</b> · " + esc(QNAME[p.q] || p.q) +
        (p.o ? "<br>" + esc(p.o) : "") + (p.k ? "<br>" + zahl(p.k) + " Kunden betroffen" : "") +
        "<br>" + (p.g ? "Beginn " : "seit ") + zeit(p.s) + (p.e ? "<br>voraussichtlich bis " + zeit(p.e) : "") + (p.t ? '<br><small>' + esc(p.t) + "</small>" : ""));
      ziel.addLayer(m);
    });
    (d.bahn || []).forEach(function (b) {
      if (!b.n) return;
      var q = b.quote || 0, f = q >= 40 ? "#ff4d4d" : q >= 20 ? "#ffb020" : "#3ddc84";
      ebenen.bahn.addLayer(L.circleMarker([b.la, b.lo], { radius: 6, color: f, weight: 2, fillOpacity: 0.15, fillColor: f, className: q >= 40 ? "af-puls" : "" })
        .bindPopup("<b>" + esc(b.name) + "</b><br>" + b.aus + " von " + b.n + " Abfahrten fallen aus (" + q + " %)" + (b.stoerungen ? "<br>" + b.stoerungen + " Störungsmeldung(en)" : "") + "<br><small>Zeitraum: letzte 30 bis nächste 60 Minuten</small>"));
    });
    (d.warnungen || []).forEach(function (p) {
      ebenen.warnung.addLayer(L.circleMarker([p.la, p.lo], { radius: 11, color: FARBE.warnung, weight: 2, fillOpacity: 0.35, fillColor: FARBE.warnung, className: "af-puls" })
        .bindPopup("<b>Amtliche Warnung (NINA)</b><br>" + esc(p.t) + "<br>seit " + zeit(p.s) + '<br><a href="https://warnung.bund.de" target="_blank" rel="noopener noreferrer">warnung.bund.de</a>'));
    });
    (d.gdacs || []).forEach(function (p) {
      ebenen.kat.addLayer(L.circleMarker([p.la, p.lo], { radius: 8, color: FARBE.kat, weight: 2, fillOpacity: 0.25, fillColor: FARBE.kat, dashArray: "3 3" })
        .bindPopup("<b>" + esc(p.typ || "Ereignis") + "</b> · " + esc(p.stufe || "") + "<br>" + esc(p.name || "") + (p.land ? "<br>" + esc(p.land) : "") + "<br>seit " + zeit(p.s) + (p.u ? '<br><a href="' + esc(p.u) + '" target="_blank" rel="noopener noreferrer">Bericht</a>' : "")));
    });
    ebenenSetzen();
  }
  function nachtDatum(tageZurueck) {
    var d = new Date(Date.now() - (new Date().getUTCHours() < 8 ? 86400000 : 0) - tageZurueck * 86400000);
    return d.toISOString().slice(0, 10);
  }
  function nachtEbene() {
    var zurueck = 0, sat = "NOAA20";
    var url = function () { return "https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_" + sat + "_DayNightBand_At_Sensor_Radiance/default/" + nachtDatum(zurueck) + "/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png"; };
    var l = L.tileLayer(url(), { maxNativeZoom: 8, maxZoom: 18, opacity: 0.95, attribution: "Nachtlicht: NASA/NOAA VIIRS (GIBS), " + nachtDatum(0) });
    var fehler = 0;
    l.on("tileerror", function () { if (++fehler === 6 && zurueck < 2) { fehler = 0; zurueck++; l.setUrl(url()); A().log("info", "Nachtlicht: Bild vom " + nachtDatum(zurueck)); } });
    l.datum = function () { return nachtDatum(zurueck); };
    return l;
  }
  function ebenenSetzen() {
    if (!karte) return;
    ["normal", "nacht", "laender", "kat", "bahn", "geplant", "ungeplant", "warnung"].forEach(function (k) { if (!ebenen[k]) return; if (sichtbar[k]) ebenen[k].addTo(karte); else karte.removeLayer(ebenen[k]); });
  }

  window.Ausfall = { bauen: bauen, laden: laden, render: render };
})();
