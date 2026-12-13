/* Energie Brandenburg · Home Assistant (nur lesend) und Seite "Meine Messpunkte".
 * Adresse, Zugang und Messwerte bleiben ausschließlich im Browser dieses Geräts (localStorage bzw. Arbeitsspeicher).
 * Im Code stehen bewusst keine Adressen und keine Gerätekennungen: die Frequenz-Sensoren werden nach dem Anmelden
 * am Namensmuster erkannt. Verbindung nach dem Vorbild des Blackout-Kiekers (WebSocket, OAuth oder Token). */
(function () {
  "use strict";
  var F = window.Fmt, $ = F.$, $$ = F.$$, esc = F.esc, zahl = F.zahl;
  function A() { return window.EnergieApp; }
  function log(art, t) { A().log(art, t); }
  var VKEY = "energie.ha.zugang", AKEY = "energie.ha.anmeldung", QKEY = "energie.ha.quellen";
  var MUSTER = /^sensor\.[a-z0-9_]*(grid_frequency|netzfrequenz|wr_frequenz)(_\d+)?$/, REF_MUSTER = /^sensor\.netzfrequenz_referenz(_min|_max|_zeit|_live)?$/;
  function lesen(k) { try { return JSON.parse(localStorage.getItem(k) || "null") || {}; } catch (e) { return {}; } }
  function schreiben(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } }
  var verb = lesen(VKEY), wahl = lesen(QKEY);   // wahl: { entity_id: {name, an} }
  var HA = window.HAVerbindung = { status: "aus", text: "nicht verbunden", zustand: {}, quellen: [], ref: {} };
  var hoerer = [];
  HA.beiAenderung = function (f) { hoerer.push(f); };
  function melde(was) { hoerer.forEach(function (f) { try { f(was); } catch (e) { log("fehler", "HA-Anzeige: " + e.message); } }); }
  function status(s, text) { HA.status = s; HA.text = text; melde("status"); }
  var ws = null, msgId = 1, wartend = {}, versuch = 0, timerNeu, timerVerb, timerPing, wegNr = 0, angemeldet = false, aboId = null, nochmal = false, netzfehler = false, pong = 0;
  var nurHost = function (x) { return (x || "").trim().replace(/^(https?|wss?):\/\//i, "").replace(/\/.*$/, ""); };
  HA.hatZugang = function () { return !!(verb.token || (verb.login && verb.login.refresh)); };
  HA.einstellungen = function () { return { host: verb.host || "", fern: verb.fern || "" }; };
  var sicher = location.protocol === "https:";

  /* ---------- Anmeldung ---------- */
  function tokenHolen(basis, felder) {
    return fetch(basis + "/auth/token", { method: "POST", body: new URLSearchParams(felder) }).then(function (r) {
      if (!r.ok) { var e = new Error("HA antwortet " + r.status); e.status = r.status; throw e; }
      return r.json();
    });
  }
  function zugang(erzwingen) {
    netzfehler = false;
    if (!verb.login) return Promise.resolve(verb.token);
    var L = verb.login;
    if (!erzwingen && L.access && L.ablauf - Date.now() > 60000) return Promise.resolve(L.access);
    return tokenHolen(L.basis, { grant_type: "refresh_token", refresh_token: L.refresh, client_id: L.client }).then(function (j) {
      L.access = j.access_token; L.ablauf = Date.now() + (j.expires_in || 1800) * 1000; schreiben(VKEY, verb); return L.access;
    }).catch(function (e) {
      log("info", "HA-Anmeldung erneuern: " + e.message);
      if (e.status === 400 || e.status === 403) { verb.login = null; schreiben(VKEY, verb); return null; }
      if (!e.status) { netzfehler = true; return null; }
      return L.access;
    });
  }
  HA.anmelden = function (host, fern) {
    var ziel = sicher ? "https://" + (fern || host) : "http://" + (host || fern), client = location.origin + "/";
    var z = new Uint8Array(16); crypto.getRandomValues(z);
    var state = [].map.call(z, function (b) { return b.toString(16).padStart(2, "0"); }).join("");
    schreiben(AKEY, { state: state, basis: ziel, client: client, host: host, fern: fern, t: Date.now() });
    log("bedienung", "Weiter zur HA-Anmeldung");
    location.href = ziel + "/auth/authorize?response_type=code&client_id=" + encodeURIComponent(client) + "&redirect_uri=" + encodeURIComponent(location.origin + location.pathname) + "&state=" + state;
  };
  function anmeldungAbschliessen() {
    var q = new URLSearchParams(location.search), code = q.get("code"), fehler = q.get("error");
    if (!q.get("state") || (!code && !fehler)) return false;
    var a = lesen(AKEY); try { localStorage.removeItem(AKEY); } catch (e) { }
    history.replaceState(null, "", location.pathname + "#messpunkte");
    if (fehler || a.state !== q.get("state") || Date.now() - (a.t || 0) > 15 * 60000) { log("fehler", "HA-Anmeldung nicht abgeschlossen" + (fehler ? ": " + fehler : " (Rückmeldung passt nicht, Token-Weg nutzen)")); status("fehler", "Anmeldung fehlgeschlagen"); return true; }
    tokenHolen(a.basis, { grant_type: "authorization_code", code: code, client_id: a.client }).then(function (j) {
      verb = { host: a.host, fern: a.fern, login: { access: j.access_token, refresh: j.refresh_token, ablauf: Date.now() + (j.expires_in || 1800) * 1000, basis: a.basis, client: a.client } };
      schreiben(VKEY, verb); log("info", "Bei Home Assistant angemeldet"); HA.verbinden();
    }).catch(function (e) { log("fehler", "HA-Anmeldung abschließen: " + e.message); status("fehler", "Anmeldung fehlgeschlagen (Token-Weg nutzen)"); });
    return true;
  }
  HA.tokenSetzen = function (host, fern, token) { verb = { host: nurHost(host), fern: nurHost(fern), token: token.trim() }; schreiben(VKEY, verb); log("bedienung", "HA-Token gespeichert"); versuch = 0; HA.verbinden(); };
  HA.abmelden = function () { trennen(); verb = {}; HA.zustand = {}; HA.quellen = []; HA.ref = {}; try { localStorage.removeItem(VKEY); localStorage.removeItem(QKEY); } catch (e) { } wahl = {}; log("bedienung", "HA-Zugang und Messpunkt-Auswahl gelöscht"); status("aus", "nicht verbunden"); };

  /* ---------- Verbindung ---------- */
  function wege() {
    var h = nurHost(verb.host), f = nurHost(verb.fern), w = [];
    if (sicher) { if (f || h) w.push({ url: "wss://" + (f || h) + "/api/websocket", art: "fern" }); return w; }
    if (h) w.push({ url: "ws://" + h + "/api/websocket", art: "lokal" });
    if (f) w.push({ url: "wss://" + f + "/api/websocket", art: "fern" });
    return w;
  }
  function trennen() {
    clearTimeout(timerNeu); clearTimeout(timerVerb); clearInterval(timerPing);
    var alt = ws; ws = null;
    if (alt) { alt.onmessage = alt.onclose = alt.onerror = null; try { alt.close(); } catch (e) { } }
    Object.keys(wartend).forEach(function (i) { wartend[i].nein(new Error("Verbindung getrennt")); delete wartend[i]; });
  }
  function spaeterNeu() { clearTimeout(timerNeu); timerNeu = setTimeout(HA.verbinden, Math.min(60, Math.pow(2, Math.min(versuch++, 6))) * 1000); }
  function naechsterWeg() { if (wegNr + 1 < wege().length) { wegNr++; HA.verbinden(true); } else { wegNr = 0; spaeterNeu(); } }
  HA.verbinden = function (weiter) {
    if (!HA.hatZugang()) { status("aus", "nicht verbunden"); return; }
    trennen(); if (weiter !== true) wegNr = 0;
    var alle = wege(); if (!alle.length) { status("fehler", "keine Adresse eingetragen"); return; }
    var weg = alle[wegNr] || alle[0]; angemeldet = false;
    status("warte", "verbinde …");
    var s; try { s = new WebSocket(weg.url); } catch (e) { log("fehler", "HA: Adresse ungültig"); status("fehler", "Adresse ungültig"); return; }
    ws = s;
    timerVerb = setTimeout(function () { if (s === ws && !angemeldet) { trennen(); status("fehler", "keine Antwort"); log("info", "HA: keine Antwort (" + weg.art + ")"); naechsterWeg(); } }, weg.art === "lokal" && alle.length > 1 ? 3500 : 8000);
    s.onmessage = function (ev) { if (s !== ws) return; var m; try { m = JSON.parse(ev.data); } catch (e) { return; } empfangen(m); };
    s.onclose = function (ev) { if (s !== ws) return; var war = angemeldet; trennen(); status("fehler", "getrennt"); log("info", "HA getrennt (Code " + ev.code + ")"); if (war) spaeterNeu(); else naechsterWeg(); };
  };
  function senden(m, frist) {
    return new Promise(function (ok, nein) {
      if (!ws || ws.readyState !== 1) return nein(new Error("nicht verbunden"));
      var id = msgId++; m.id = id; wartend[id] = { ok: ok, nein: nein, typ: m.type }; ws.send(JSON.stringify(m));
      if (frist !== 0) setTimeout(function () { if (wartend[id]) { delete wartend[id]; nein(new Error("Zeitüberschreitung")); } }, frist || 20000);
    });
  }
  function nameAus(id, attr) {
    var n = (attr && attr.friendly_name) || id.replace(/^sensor\./, "").replace(/_/g, " ");
    n = n.replace(/\b(grid[ _]frequency|netz ?frequenz|wr[ _]frequenz|frequency|frequenz)\b/ig, "").replace(/\(?\bq\d{6,}\b\)?/ig, "").replace(/\s{2,}/g, " ").trim();
    var t = n.split(" "), h = t.length / 2;   // manche Geräte nennen ihren Namen doppelt
    if (h >= 1 && h === Math.floor(h) && t.slice(0, h).join(" ").toLowerCase() === t.slice(h).join(" ").toLowerCase()) n = t.slice(0, h).join(" ");
    return n || id;
  }
  function entdecken() {
    return senden({ type: "get_states" }, 45000).then(function (liste) {
      var quellen = [], ref = {};
      (liste || []).forEach(function (s) {
        var id = s.entity_id, m = id.match(REF_MUSTER);
        if (m) { ref[m[1] ? m[1].slice(1) : "mittel"] = id; return; }
        if (id === "sensor.netzfrequenz_nordeuropa") { ref.nord = id; return; }   // Paket stromausfall_live.yaml (Reiter Ausfälle)
        if (!MUSTER.test(id)) return;
        var w = wahl[id] || {};
        quellen.push({ id: id, vorschlag: nameAus(id, s.attributes), name: w.name || nameAus(id, s.attributes), an: w.an !== false, cloud: /grid_frequency/.test(id) });
      });
      quellen.sort(function (a, b) { return a.name.localeCompare(b.name, "de"); });
      HA.quellen = quellen; HA.ref = ref;
      log("info", "HA: " + quellen.length + " Frequenz-Sensoren erkannt" + (ref.mittel ? ", Referenz vorhanden" : ""));
    });
  }
  function ids() { return HA.quellen.map(function (q) { return q.id; }).concat(Object.keys(HA.ref).map(function (k) { return HA.ref[k]; })); }
  HA.umbenennen = function (id, name, an) {
    HA.quellen.forEach(function (q) { if (q.id !== id) return; q.name = name.trim() || q.vorschlag; q.an = an; wahl[id] = { name: name.trim(), an: an }; });
    schreiben(QKEY, wahl);
  };
  function merke(id, s, lu) { HA.zustand[id] = { state: s, lu: lu }; }
  function paket(ev) {
    var ms = function (x) { return x ? x * 1000 : null; };
    Object.keys(ev.a || {}).forEach(function (id) { var x = ev.a[id]; merke(id, x.s, Math.max(ms(x.lc) || 0, ms(x.lu) || 0) || Date.now()); });
    Object.keys(ev.c || {}).forEach(function (id) {
      var d = ev.c[id]["+"]; if (!d) return;
      var t = Math.max(ms(d.lc) || 0, ms(d.lu) || 0) || Date.now();
      if ("s" in d) merke(id, d.s, t); else if (HA.zustand[id]) HA.zustand[id].lu = t;
    });
    melde("werte");
  }
  function empfangen(m) {
    if (m.type === "auth_required") {
      var sock = ws;
      zugang().then(function (t) { if (ws !== sock) return; if (!t) { trennen(); if (netzfehler) { status("fehler", "HA nicht erreichbar"); return spaeterNeu(); } return status("fehler", "Anmeldung abgelaufen"); } sock.send(JSON.stringify({ type: "auth", access_token: t })); });
    } else if (m.type === "auth_invalid") {
      trennen(); log("fehler", "HA: Anmeldung abgelehnt");
      if (verb.login && !nochmal) { nochmal = true; zugang(true).then(function (t) { if (t) HA.verbinden(); else status("fehler", "Anmeldung abgelaufen"); }); return; }
      status("fehler", "Anmeldung abgelehnt");
    } else if (m.type === "auth_ok") {
      clearTimeout(timerVerb); versuch = 0; angemeldet = true; nochmal = false; pong = Date.now();
      var s2 = ws;
      timerPing = setInterval(function () { if (Date.now() - pong > 60000) return HA.verbinden(); senden({ type: "ping" }, 10000).then(function () { pong = Date.now(); }).catch(function () { }); }, 25000);
      entdecken().then(function () {
        if (ws !== s2) return;
        status("ok", "verbunden");
        if (ids().length) { aboId = msgId; senden({ type: "subscribe_entities", entity_ids: ids() }, 0).catch(function (e) { log("fehler", "HA-Abo: " + e.message); }); }
        melde("verbunden");
      }).catch(function (e) { if (ws === s2) { log("fehler", "HA-Sensorliste: " + e.message); status("fehler", "Sensorliste nicht lesbar"); } });
    } else if (m.type === "event" && m.id === aboId) { pong = Date.now(); paket(m.event); }
    else if (m.type === "result" || m.type === "pong") {
      pong = Date.now(); var w = wartend[m.id]; if (!w) return;
      if (w.typ === "subscribe_entities") { if (!m.success) { delete wartend[m.id]; w.nein(new Error((m.error && m.error.message) || "Fehler")); } return; }
      delete wartend[m.id];
      if (m.type === "pong" || m.success) w.ok(m.result); else w.nein(new Error((m.error && m.error.message) || "Fehler"));
    }
  }
  /* Verlauf: { id: [[ms, Zahl|null], …] }; null = unavailable/unknown */
  HA.verlauf = function (stunden) {
    var liste = ids(); if (!liste.length) return Promise.resolve({});
    return senden({ type: "history/history_during_period", start_time: new Date(Date.now() - stunden * 36e5).toISOString(), end_time: new Date().toISOString(), entity_ids: liste, minimal_response: true, no_attributes: true, significant_changes_only: false }, 90000).then(function (res) {
      var aus = {};
      liste.forEach(function (id) { aus[id] = ((res && res[id]) || []).map(function (p) { var v = parseFloat(p.s); return [Math.round((p.lu != null ? p.lu : p.lc || 0) * 1000), isFinite(v) && v > 45 && v < 55 ? v : null]; }); });
      return aus;
    });
  };
  HA.start = function () {
    if (anmeldungAbschliessen()) return true;
    if (HA.hatZugang()) HA.verbinden();
    document.addEventListener("visibilitychange", function () { if (!document.hidden && HA.hatZugang() && (!ws || ws.readyState > 1)) { versuch = 0; HA.verbinden(); } });
    return false;
  };

  /* ============================== Auswertung je Quelle ============================== */
  var LUECKE = 30 * 60000;
  /* refFn(ms) -> Referenz in Hz oder null */
  function auswerten(reihe, von, bis, refFn) {
    var w = reihe.filter(function (p) { return p[1] != null && p[0] >= von; });
    var aus = { n: w.length, ausfallZahl: 0, ausfallMs: 0, luecken: 0, lueckeMax: 0 };
    for (var i = 0; i < reihe.length; i++) if (reihe[i][1] == null) {
      var ende = i + 1 < reihe.length ? reihe[i + 1][0] : bis;
      if (i && reihe[i - 1][1] == null) { aus.ausfallMs += ende - Math.max(von, reihe[i][0]); continue; }
      aus.ausfallZahl++; aus.ausfallMs += Math.max(0, ende - Math.max(von, reihe[i][0]));
    }
    if (!w.length) return aus;
    var s = 0, mn = w[0], mx = w[0], dt = [], ds = 0, da = 0, dn = 0;
    w.forEach(function (p, i) {
      s += p[1]; if (p[1] < mn[1]) mn = p; if (p[1] > mx[1]) mx = p;
      if (i) { var d = p[0] - w[i - 1][0]; dt.push(d); if (d > LUECKE) { aus.luecken++; aus.lueckeMax = Math.max(aus.lueckeMax, d); } }
      var r = refFn(p[0]); if (r != null) { ds += p[1] - r; da += Math.abs(p[1] - r); dn++; }
    });
    dt.sort(function (a, b) { return a - b; });
    aus.letzter = w[w.length - 1]; aus.min = mn; aus.max = mx; aus.mittel = s / w.length;
    aus.abstand = dt.length ? dt[Math.floor(dt.length / 2)] : null;
    if (dn) { aus.versatz = ds / dn; aus.abweichung = da / dn; aus.verglichen = dn; }
    return aus;
  }

  /* ============================== Seite "Meine Messpunkte" ============================== */
  var FARBEN = ["#ffc542", "#3ddc84", "#ff7a8a", "#b79bff", "#ff9a5a", "#5eead4", "#f0abfc"], REF_FARBE = "#4fb3ff";
  var el = null, hist = null, stunden = 24, histZeit = 0, ladend = false, histFehler = "", formOffen = false;
  function aktive() { return HA.quellen.filter(function (q) { return q.an; }); }
  function farbe(q) { return FARBEN[HA.quellen.indexOf(q) % FARBEN.length]; }
  function referenz(von, bis) {
    var haRef = HA.ref.mittel && hist && (hist[HA.ref.mittel] || []).filter(function (p) { return p[1] != null; });
    if (haRef && haRef.length > 10) return { name: "Referenz aus Home Assistant", pts: haRef, band: null, bei: stufenwert(haRef, 5 * 60000) };
    var min = window.Netz.minuten(von, bis);
    if (!min.length) return null;
    var karte = {}; min.forEach(function (p) { karte[Math.floor(p.t / 60000)] = p.m; });
    var jede = Math.max(1, Math.round(min.length / 700)), pts = [], band = [];
    for (var i = 0; i < min.length; i += jede) {
      var t = min.slice(i, i + jede), s = 0, lo = 99, hi = 0; t.forEach(function (p) { s += p.m; lo = Math.min(lo, p.lo); hi = Math.max(hi, p.hi); });
      pts.push([t[0].t, s / t.length]); band.push([t[0].t, lo, hi]);
    }
    return { name: "Öffentliche Referenz (Energy-Charts)", pts: pts, band: band, bei: function (t) { var v = karte[Math.floor(t / 60000)]; return v == null ? null : v; } };
  }
  function stufenwert(pts, maxAlter) {
    return function (t) { var a = 0, b = pts.length - 1, r = null; while (a <= b) { var m = (a + b) >> 1; if (pts[m][0] <= t) { r = pts[m]; a = m + 1; } else b = m - 1; } return r && t - r[0] <= maxAlter ? r[1] : null; };
  }
  function grenzenY(listen) {
    var halb = 0.06;
    listen.forEach(function (l) { l.forEach(function (v) { if (v != null) halb = Math.max(halb, Math.abs(v - 50) * 1.12); }); });
    return { y0: 50 - halb, y1: 50 + halb };
  }
  function zeichne(box, von, bis, quellen, ref, hoehe) {
    var serien = [];
    if (ref) serien.push({ farbe: REF_FARBE, pts: ref.pts, band: ref.band, luecke: stunden * 36e5 / 50, breite: 1 });
    quellen.forEach(function (q) {
      var r = (hist && hist[q.id]) || [];
      serien.push({ farbe: farbe(q), pts: r, luecke: LUECKE, punkte: true, breite: 1.7 });
    });
    var y = grenzenY(serien.map(function (s) { return s.pts.filter(function (p) { return p[0] >= von; }).map(function (p) { return p[1]; }); }));
    window.Diagramm(box, {
      x0: von, x1: bis, y0: y.y0, y1: y.y1, hoehe: hoehe, serien: serien, titel: "Frequenz eigener Messpunkte",
      zonen: [{ y0: 49.95, y1: 50.05, klasse: "z-normal" }], linien: [{ y: 50, klasse: "l-soll" }, { y: 49.9, klasse: "l-gelb" }, { y: 50.1, klasse: "l-gelb" }],
      info: function (t) {
        var teile = ["<b>" + F.zeit(t) + "</b>"];
        quellen.forEach(function (q) { var v = stufenwert((hist && hist[q.id]) || [], LUECKE)(t); teile.push('<span style="color:' + farbe(q) + '">' + esc(q.name) + " " + (v == null ? "–" : zahl(v, 2)) + "</span>"); });
        if (ref) { var r = ref.bei(t); teile.push('<span style="color:' + REF_FARBE + '">Referenz ' + (r == null ? "–" : zahl(r, 3)) + "</span>"); }
        return teile.join(" · ");
      }
    });
  }
  function seite() {
    if (!el) return;
    var verbunden = HA.status === "ok";
    var html = "";
    if (!HA.hatZugang() || formOffen) { el.innerHTML = formular(); return; }
    html += '<section class="kachel"><div class="hero-kopf"><span class="hero-ueber">Home Assistant</span><span class="ampel ' + (verbunden ? "gruen" : HA.status === "warte" ? "gelb" : "rot") + '"><b aria-hidden="true">' + (verbunden ? "✓" : "!") + "</b>" + esc(HA.text) + "</span></div>" +
      '<p class="hinweis-text">Cloud-Wechselrichter melden nur etwa alle 6 Minuten, gerundet auf 0,01 Hz. Kurze Frequenzsprünge sieht man dort nicht, sondern in der öffentlichen 1-Sekunden-Reihe.</p>' +
      '<div class="knopf-zeile"><button type="button" class="knopf" data-sicht="frequenz">Öffentliche 1-s-Reihe ›</button><button type="button" class="knopf" data-ha="form">Zugang ändern</button></div></section>';
    html += '<div class="segment" role="group" aria-label="Zeitraum">' + [[6, "6 h"], [24, "24 h"], [168, "7 Tage"]].map(function (x) { return '<button type="button" data-hs="' + x[0] + '" aria-pressed="' + (stunden === x[0]) + '">' + x[1] + "</button>"; }).join("") + "</div>";
    if (!hist) { el.innerHTML = html + '<section class="kachel"><p class="leer">' + (histFehler ? "Verlauf nicht lesbar: " + esc(histFehler) : verbunden || HA.status === "warte" ? "Verlauf wird geladen …" : "Home Assistant ist nicht erreichbar. Adresse und Netz prüfen.") + "</p></section>"; return; }
    var bis = Date.now(), von = bis - stunden * 36e5, ref = referenz(von, bis), qs = aktive();
    if (!HA.quellen.length) html += '<section class="kachel"><p class="leer">Keine Frequenz-Sensoren gefunden. Erkannt werden Sensoren, deren Kennung auf grid_frequency, netzfrequenz oder wr_frequenz endet.</p></section>';
    else html += '<section class="kachel"><h3>Vergleich</h3><div class="leg">' + qs.map(function (q) { return '<span><i style="background:' + farbe(q) + '"></i>' + esc(q.name) + "</span>"; }).join("") + (ref ? '<span><i style="background:' + REF_FARBE + '"></i>' + esc(ref.name) + "</span>" : "") + '</div><div id="m-gemeinsam"></div></section>';
    qs.forEach(function (q) {
      var r = hist[q.id] || [], a = auswerten(r, von, bis, ref ? ref.bei : function () { return null; });
      var z = HA.zustand[q.id], jetzt = z ? parseFloat(z.state) : NaN, weg = z && !isFinite(jetzt);
      var kz = function (n, v, s) { return '<div class="kz"><span>' + n + "</span><b>" + v + "</b><small>" + (s || "") + "</small></div>"; };
      html += '<section class="kachel quelle" data-q="' + esc(q.id) + '"><h3><i style="background:' + farbe(q) + '"></i>' + esc(q.name) + "</h3>" +
        '<div class="q-wert"><span class="gross">' + (isFinite(jetzt) ? zahl(jetzt, 2) + "<small>Hz</small>" : "–") + "</span><span class=\"meta\">" + (weg ? "zurzeit nicht verfügbar (" + esc(z.state) + ")" : z ? "gemeldet " + F.alter(z.lu) : "kein Wert") + "</span></div>";
      if (!a.n) html += '<p class="leer">Im Zeitraum keine Werte.</p>';
      else html += '<div class="m-chart"></div><div class="kz-gitter">' +
        kz("Minimum", zahl(a.min[1], 2) + " Hz", F.zeit(a.min[0])) + kz("Maximum", zahl(a.max[1], 2) + " Hz", F.zeit(a.max[0])) + kz("Mittel", zahl(a.mittel, 3) + " Hz", zahl(a.n) + (a.n === 1 ? " Meldung" : " Meldungen")) +
        kz("Zur Referenz", a.abweichung == null ? "–" : "Ø " + zahl(a.abweichung * 1000, 0) + " mHz", a.versatz == null ? "keine gleichzeitigen Werte" : "Versatz " + (a.versatz >= 0 ? "+" : "−") + zahl(Math.abs(a.versatz) * 1000, 0) + " mHz") +
        kz("Meldeabstand", a.abstand == null ? "–" : F.dauer(a.abstand / 1000), "Median zwischen Änderungen") +
        kz("Ausfälle", a.ausfallZahl ? a.ausfallZahl + " × · " + F.dauer(a.ausfallMs / 1000) : "keine", a.luecken ? a.luecken + " Lücke(n) > 30 min, längste " + F.dauer(a.lueckeMax / 1000) : "keine Lücke > 30 min") + "</div>";
      html += "</section>";
    });
    html += '<details class="kachel"><summary>Messpunkte auswählen und benennen</summary>' + HA.quellen.map(function (q) { return '<div class="q-wahl" data-q="' + esc(q.id) + '"><input type="checkbox" aria-label="anzeigen"' + (q.an ? " checked" : "") + '><input type="text" aria-label="Name" value="' + esc(q.name) + '" placeholder="' + esc(q.vorschlag) + '"><small>' + esc(q.id) + "</small></div>"; }).join("") + '<button type="button" class="knopf" data-ha="namen">Speichern</button></details>';
    html += '<p class="meta">Die Werte werden direkt aus deinem Home Assistant in diesen Browser geladen und nirgends sonst gespeichert oder übertragen. Gleiche Werte hintereinander speichert Home Assistant nur einmal.</p>';
    el.innerHTML = html;
    if ($("#m-gemeinsam", el)) zeichne($("#m-gemeinsam", el), von, bis, qs, ref, 250);
    qs.forEach(function (q) { var b = $('.quelle[data-q="' + q.id + '"] .m-chart', el); if (b) zeichne(b, von, bis, [q], ref, 160); });
  }
  function formular() {
    var e = HA.einstellungen(), sa = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
    return '<section class="kachel einrichten"><div class="steckdose" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11l8-7 8 7"/><path d="M6 10v10h12V10"/><path d="M12.5 11.5l-2.5 4h3l-2 3.5"/></svg></div>' +
      "<h4>Eigene Messpunkte anzeigen</h4><p>Verbinde diese App mit deinem Home Assistant. Dann bekommt jeder Wechselrichter, der eine Netzfrequenz meldet, seine eigene Kurve und Auswertung neben der öffentlichen Referenz.</p>" +
      '<p class="meta">Adresse, Anmeldung und Werte bleiben nur in diesem Browser. Die App liest nur. Am besten einen eigenen Home-Assistant-Benutzer ohne Admin-Rechte verwenden, denn der Zugang hat alle Rechte dieses Benutzers.</p></section>' +
      '<section class="kachel formular"><label for="ha-host">Adresse im Heimnetz (z. B. name.local:8123)</label><input id="ha-host" type="text" value="' + esc(e.host) + '" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      '<label for="ha-fern">Fernzugriff per https (leer = keiner)</label><input id="ha-fern" type="text" value="' + esc(e.fern) + '" autocapitalize="off" autocorrect="off" spellcheck="false">' +
      (sicher ? '<p class="meta">Diese Seite läuft über https. Darum braucht es eine https-Adresse (Fernzugriff); die reine Heimnetz-Adresse blockiert der Browser.</p>' : "") +
      '<label for="ha-token">Langlebiger Zugriffstoken (Home Assistant: Profil, Sicherheit)</label><input id="ha-token" type="password" autocomplete="off" autocapitalize="off" spellcheck="false">' +
      '<div class="knopf-zeile"><button type="button" class="knopf haupt" data-ha="token">Mit Token verbinden</button>' + (sa ? "" : '<button type="button" class="knopf" data-ha="login">Über die HA-Seite anmelden</button>') +
      (HA.hatZugang() ? '<button type="button" class="knopf" data-ha="ab">Zugang löschen</button><button type="button" class="knopf" data-ha="zurueck">Zurück zu den Werten</button>' : "") + "</div>" +
      '<p class="meta" id="ha-meldung">' + (HA.status === "fehler" ? "Letzter Versuch: " + esc(HA.text) : "") + "</p></section>";
  }
  function klick(e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-hs")) { stunden = +b.getAttribute("data-hs"); hist = null; log("bedienung", "Messpunkte: " + b.textContent); seite(); laden(); return; }
    var art = b.getAttribute("data-ha"); if (!art) return;
    if (art === "form") { formOffen = true; seite(); }
    else if (art === "zurueck") { formOffen = false; seite(); }
    else if (art === "ab") { HA.abmelden(); hist = null; formOffen = false; seite(); }
    else if (art === "namen") { $$(".q-wahl", el).forEach(function (z) { HA.umbenennen(z.getAttribute("data-q"), $('input[type="text"]', z).value, $('input[type="checkbox"]', z).checked); }); log("bedienung", "Messpunkte gespeichert"); A().toast("Gespeichert"); seite(); }
    else {
      var h = nurHost($("#ha-host", el).value), f = nurHost($("#ha-fern", el).value), t = $("#ha-token", el).value.trim(), m = $("#ha-meldung", el);
      if (!h && !f) { m.textContent = "Bitte zuerst eine Adresse eintragen."; return; }
      if (art === "login") { HA.anmelden(h, f); return; }
      if (!t) { m.textContent = "Bitte den Token einfügen."; return; }
      formOffen = false; hist = null; HA.tokenSetzen(h, f, t);
    }
  }
  function laden() {
    if (!el || HA.status !== "ok" || ladend) return;
    ladend = true; var s = stunden;
    Promise.all([HA.verlauf(s), window.Netz.laden()]).then(function (r) {
      if (s === stunden) { hist = r[0]; histZeit = Date.now(); histFehler = ""; }
    }).catch(function (e) { histFehler = e.message; log("fehler", "HA-Verlauf: " + e.message); }).then(function () {
      ladend = false;
      if (!el) return;
      if (s !== stunden) return laden();
      if (!formOffen) seite();
    });
  }
  HA.beiAenderung(function (was) {
    if (!el || formOffen) return;
    if (was === "verbunden") { seite(); laden(); }
    else if (was === "status") seite();
  });
  window.Sichten.messpunkte = {
    titel: "Meine Messpunkte",
    auf: function (ziel) {
      el = document.createElement("div"); el.className = "sicht"; ziel.appendChild(el); el.addEventListener("click", klick);
      formOffen = false; seite(); if (Date.now() - histZeit > 60000 || !hist) laden();
    },
    tick: function () { var a = document.activeElement; if (a && /INPUT|TEXTAREA/.test(a.tagName)) return; var d = el && $("details", el); if (d && d.open) return; laden(); },
    breite: function () { var a = document.activeElement; if (!formOffen && !(a && /INPUT/.test(a.tagName))) seite(); },
    zu: function () { el = null; formOffen = false; }
  };
})();
