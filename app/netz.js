/* Energie Brandenburg · Netzfrequenz: Datenspeicher (data/netzfrequenz/*.json), Diagramm-Baustein und Detailseite.
 * Quelle der Reihe: Energy-Charts (Fraunhofer ISE), CC BY 4.0. Abweichungen kommen als mHz, gerechnet wird in Hz. */
(function () {
  "use strict";
  window.Sichten = window.Sichten || {};
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  function A() { return window.EnergieApp; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function zahl(v, n) { return v == null || !isFinite(v) ? "–" : v.toLocaleString("de-DE", { minimumFractionDigits: n || 0, maximumFractionDigits: n || 0 }); }
  function mhz(hz) { var v = Math.round((hz - 50) * 1000); return (v > 0 ? "+" : v < 0 ? "−" : "±") + Math.abs(v) + " mHz"; }
  function uhr(ms, sek) { return new Date(ms).toLocaleTimeString("de-DE", sek ? { hour: "2-digit", minute: "2-digit", second: "2-digit" } : { hour: "2-digit", minute: "2-digit" }); }
  function tagKurz(ms) { return new Date(ms).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }); }
  function zeit(ms, sek) { return ms == null || !isFinite(ms) ? "–" : tagKurz(ms) + " " + uhr(ms, sek); }
  function alter(ms) {
    if (ms == null || !isFinite(ms)) return "unbekannt";
    var m = Math.max(0, Math.round((Date.now() - ms) / 60000));
    return m < 1 ? "gerade eben" : m < 90 ? "vor " + m + " min" : m < 48 * 60 ? "vor " + Math.round(m / 60) + " Std." : "vor " + Math.round(m / 1440) + " Tagen";
  }
  function dauer(sek) {
    sek = Math.round(sek);
    if (sek < 60) return sek + " s";
    var m = Math.floor(sek / 60);
    return m < 90 ? m + " min" + (sek % 60 && m < 10 ? " " + (sek % 60) + " s" : "") : zahl(sek / 3600, 1) + " Std.";
  }
  window.Fmt = { $: $, $$: $$, esc: esc, zahl: zahl, mhz: mhz, uhr: uhr, tagKurz: tagKurz, zeit: zeit, alter: alter, dauer: dauer };

  /* ============================== Datenspeicher ============================== */
  var N = window.Netz = { index: null, ereignisse: null, tage: {}, fehler: "" };
  function holen(pfad) {
    return fetch(A().DATA_PFAD + pfad, { cache: "no-store" }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); });
  }
  var laufend = {};
  /* anzahl = wie viele der neuesten Tagesdateien gebraucht werden (Standard: alle) */
  N.laden = function (anzahl) {
    var k = String(anzahl || 0);
    if (laufend[k]) return laufend[k];
    laufend[k] = Promise.all([holen("netzfrequenz.json"), holen("frequenz_ereignisse.json")]).then(function (r) {
      N.index = r[0]; N.ereignisse = r[1];
      var liste = (r[0].tage || []).slice(anzahl ? -anzahl : 0);
      Object.keys(N.tage).forEach(function (t) { if ((r[0].tage || []).indexOf(t) < 0) delete N.tage[t]; });
      return Promise.all(liste.map(function (t) {
        if (N.tage[t] && N.tage[t].fertig) return null;
        return holen("netzfrequenz/" + t + ".json").then(function (d) { N.tage[t] = d; }).catch(function (e) { A().log("fehler", "Frequenz " + t + ": " + e.message); });
      }));
    }).then(function () { N.fehler = ""; }).catch(function (e) { if (!N.fehler) A().log("fehler", "Netzfrequenz laden: " + e.message); N.fehler = e.message; })
      .then(function () { delete laufend[k]; return N; });
    return laufend[k];
  };
  /* Minutenwerte im Fenster [von, bis] (ms), aufsteigend */
  N.minuten = function (von, bis) {
    var aus = [];
    Object.keys(N.tage).sort().forEach(function (k) {
      var d = N.tage[k], t0 = d.t0 * 1000;
      if (t0 + 864e5 < von || t0 > bis) return;
      for (var i = 0; i < d.m.length; i++) {
        var t = t0 + i * 60000;
        if (t < von - 60000 || t > bis || d.m[i] == null) continue;
        aus.push({ t: t, m: 50 + d.m[i] / 1000, lo: 50 + d.lo[i] / 1000, hi: 50 + d.hi[i] / 1000, sd: d.sd[i] / 1000, n: d.n[i], a05: d.a05[i], a10: d.a10[i], a15: d.a15[i] });
      }
    });
    return aus;
  };
  N.grenzen = function () {
    var k = Object.keys(N.tage).sort(); if (!k.length) return null;
    var l = N.tage[k[k.length - 1]].letzter;
    return { von: N.tage[k[0]].t0 * 1000, bis: l[0] * 1000, hz: l[1] };
  };
  N.schnipsel = function (t) {
    var k = Object.keys(N.tage);
    for (var i = 0; i < k.length; i++) { var s = (N.tage[k[i]].schnipsel || {})[t]; if (s) return s.map(function (v, j) { return [(t - 45 + j) * 1000, v == null ? null : 50 + v / 1000]; }); }
    return null;
  };

  /* ============================== Diagramm (SVG) ============================== */
  function xSchritt(spanne) {
    var s = [15e3, 30e3, 6e4, 3e5, 6e5, 9e5, 18e5, 36e5, 72e5, 108e5, 216e5, 432e5, 864e5, 1728e5];
    for (var i = 0; i < s.length; i++) if (spanne / s[i] <= 5.2) return s[i];
    return 864e5 * 7;
  }
  function xText(t, spanne, schritt) {
    if (schritt >= 864e5) return new Date(t).toLocaleDateString("de-DE", { weekday: "short", day: "numeric" });
    return uhr(t, spanne <= 5 * 6e4);
  }
  /* o: {x0,x1,y0,y1,hoehe,serien:[{name,farbe,pts:[[ms,v]],band:[[ms,lo,hi]],luecke,punkte,breite}],linien:[{y,klasse,text}],zonen:[{y0,y1,klasse}],marke,info(ms),ziehen(dms),titel} */
  function diagramm(el, o) {
    var W = Math.max(300, Math.min(1100, Math.round(el.clientWidth || 340))), H = o.hoehe || 230, L = 38, R = 8, T = 8, B = 20, pw = W - L - R, ph = H - T - B;
    var X = function (t) { return L + (t - o.x0) / (o.x1 - o.x0) * pw; }, Y = function (v) { return T + (o.y1 - Math.min(o.y1, Math.max(o.y0, v))) / (o.y1 - o.y0) * ph; };
    var g = "";
    (o.zonen || []).forEach(function (z) { g += '<rect class="' + z.klasse + '" x="' + L + '" width="' + pw + '" y="' + Y(z.y1).toFixed(1) + '" height="' + (Y(z.y0) - Y(z.y1)).toFixed(1) + '"/>'; });
    var yr = o.y1 - o.y0, ys = yr > 1 ? 0.5 : yr > 0.5 ? 0.2 : yr > 0.24 ? 0.1 : yr > 0.12 ? 0.05 : yr > 0.05 ? 0.02 : 0.01;
    for (var v = Math.ceil(o.y0 / ys - 1e-6) * ys; v <= o.y1 + 1e-6; v += ys) g += '<line class="gitter" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text x="' + (L - 4) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + zahl(v, 2) + "</text>";
    var sp = o.x1 - o.x0, xs = xSchritt(sp), off = new Date(o.x0).getTimezoneOffset() * 60000;
    for (var t = Math.ceil((o.x0 - off) / xs) * xs + off; t <= o.x1; t += xs) { var px = X(t); if (px < L + 14 || px > W - R - 14) continue; g += '<line class="gitter" x1="' + px.toFixed(1) + '" x2="' + px.toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '"/><text x="' + px.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + xText(t, sp, xs) + "</text>"; }
    (o.linien || []).forEach(function (l) { if (l.y < o.y0 || l.y > o.y1) return; g += '<line class="' + l.klasse + '" x1="' + L + '" x2="' + (W - R) + '" y1="' + Y(l.y).toFixed(1) + '" y2="' + Y(l.y).toFixed(1) + '"/>' + (l.text ? '<text class="lt" x="' + (W - R - 2) + '" y="' + (Y(l.y) - 3).toFixed(1) + '" text-anchor="end">' + l.text + "</text>" : ""); });
    function stuecke(pts, luecke) {
      var out = [], akt = [];
      pts.forEach(function (p) {
        if (p[1] == null) { if (akt.length) out.push(akt); akt = []; return; }
        if (akt.length && luecke && p[0] - akt[akt.length - 1][0] > luecke) { out.push(akt); akt = []; }
        akt.push(p);
      });
      if (akt.length) out.push(akt); return out;
    }
    (o.serien || []).forEach(function (s) {
      if (s.band) stuecke(s.band, s.luecke).forEach(function (st) {
        var oben = st.map(function (p) { return X(p[0]).toFixed(1) + "," + Y(p[2]).toFixed(1); }), unten = st.slice().reverse().map(function (p) { return X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); });
        g += '<polygon class="fband" fill="' + s.farbe + '" points="' + oben.concat(unten).join(" ") + '"/>';
      });
      if (!s.pts) return;
      stuecke(s.pts, s.luecke).forEach(function (st) {
        if (st.length === 1) { g += '<circle fill="' + s.farbe + '" cx="' + X(st[0][0]).toFixed(1) + '" cy="' + Y(st[0][1]).toFixed(1) + '" r="2"/>'; return; }
        g += '<path class="linie zeichnen" pathLength="1" stroke="' + s.farbe + '" stroke-width="' + (s.breite || 1.5) + '" d="' + st.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" ") + '"/>';
      });
      if (s.punkte && s.pts.length < 140) s.pts.forEach(function (p) { if (p[1] != null && p[0] >= o.x0) g += '<circle fill="' + s.farbe + '" cx="' + X(p[0]).toFixed(1) + '" cy="' + Y(p[1]).toFixed(1) + '" r="2"/>'; });
    });
    if (o.marke != null && o.marke >= o.x0 && o.marke <= o.x1) g += '<line class="ereignis-marke" x1="' + X(o.marke).toFixed(1) + '" x2="' + X(o.marke).toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '"/>';
    g += '<line class="faden" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" visibility="hidden"/>';
    var clip = "c" + Math.random().toString(36).slice(2, 8);
    el.innerHTML = '<svg class="verlauf freq' + (o.ziehen ? " zieh" : "") + '" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + esc(o.titel || "Verlauf") + '"><defs><clipPath id="' + clip + '"><rect x="' + L + '" y="0" width="' + pw + '" height="' + H + '"/></clipPath></defs>' + g + "</svg>" + (o.info ? '<p class="ablese" aria-live="polite">' + (o.hilfe || "Antippen zeigt den Wert.") + "</p>" : "");
    var svg = $("svg", el);
    $$(".linie, .fband, circle", svg).forEach(function (e) { e.setAttribute("clip-path", "url(#" + clip + ")"); });
    if (!o.info) return;
    var faden = $(".faden", svg), aus = $(".ablese", el), start = null;
    function wo(e) { var r = svg.getBoundingClientRect(); return o.x0 + ((e.clientX - r.left) / r.width * W - L) / pw * sp; }
    function zeigeBei(e) { var t = Math.max(o.x0, Math.min(o.x1, wo(e))); faden.setAttribute("x1", X(t)); faden.setAttribute("x2", X(t)); faden.setAttribute("visibility", "visible"); aus.innerHTML = o.info(t); }
    svg.addEventListener("pointerdown", function (e) { start = { x: e.clientX, t: wo(e) }; try { svg.setPointerCapture(e.pointerId); } catch (x) { } });
    svg.addEventListener("pointermove", function (e) {
      if (start && o.ziehen && Math.abs(e.clientX - start.x) > 8) { svg.style.transform = "translateX(" + (e.clientX - start.x) * 0.6 + "px)"; return; }
      if (e.pointerType === "mouse" || start) zeigeBei(e);
    });
    svg.addEventListener("pointerup", function (e) {
      if (!start) return;
      var weit = Math.abs(e.clientX - start.x) > 8; var d = start.t - wo(e); start = null; svg.style.transform = "";
      if (weit && o.ziehen) o.ziehen(d); else zeigeBei(e);
    });
    svg.addEventListener("pointercancel", function () { start = null; svg.style.transform = ""; });
  }
  window.Diagramm = diagramm;

  /* ============================== Detailseite Netzfrequenz ============================== */
  var H1 = 36e5, BLAU = "#4fb3ff";
  var F = { spanne: 24 * H1, ende: null, marke: null, ymodus: "schwellen", liste: "aus", alle: false, lupe: null };
  var el = null, standAlt = "";
  function fenster() {
    var g = N.grenzen(); if (!g) return null;
    var x1 = F.ende == null ? g.bis : Math.max(g.von + F.spanne, Math.min(g.bis, F.ende));
    return { x0: x1 - F.spanne, x1: x1, g: g };
  }
  function buendeln(min, x0, x1, px) {   // für lange Fenster: je Bildpunkt Mittel, Minimum, Maximum
    var breite = Math.max(60000, (x1 - x0) / px), aus = [], akt = null;
    min.forEach(function (p) {
      var k = Math.floor(p.t / breite);
      if (!akt || akt.k !== k) { akt = { k: k, t: p.t, s: 0, n: 0, lo: p.lo, hi: p.hi }; aus.push(akt); }
      akt.s += p.m * p.n; akt.n += p.n; akt.lo = Math.min(akt.lo, p.lo); akt.hi = Math.max(akt.hi, p.hi);
    });
    aus.forEach(function (a) { a.m = a.s / a.n; });
    return { reihe: aus, breite: breite };
  }
  /* Schwellenlinien aus der gemeinsamen Tabelle (window.Schwellen): gelb ab 100 mHz, rot ab 200 mHz */
  function schwellenLinien() {
    var S = window.Schwellen, g = S.freq.gelb / 1000, r = S.freq.rot / 1000;
    return [{ y: 50, klasse: "l-soll" }, { y: 50 - g, klasse: "l-gelb", text: zahl(50 - g, 2) }, { y: 50 + g, klasse: "l-gelb", text: zahl(50 + g, 2) }, { y: 50 - r, klasse: "l-rot", text: zahl(50 - r, 2) }, { y: 50 + r, klasse: "l-rot", text: zahl(50 + r, 2) }];
  }
  function zeichneVerlauf() {
    var box = $("#f-chart", el), w = fenster(); if (!box || !w) return;
    var min = N.minuten(w.x0, w.x1);
    var b = buendeln(min, w.x0, w.x1, Math.max(200, box.clientWidth - 46));
    var lo = 50, hi = 50; min.forEach(function (p) { lo = Math.min(lo, p.lo); hi = Math.max(hi, p.hi); });
    var halb = Math.max(F.ymodus === "schwellen" ? 0.23 : 0.025, Math.max(50 - lo, hi - 50) * 1.12);
    diagramm(box, {
      x0: w.x0, x1: w.x1, y0: 50 - halb, y1: 50 + halb, hoehe: 250, titel: "Netzfrequenz " + zeit(w.x0) + " bis " + zeit(w.x1), marke: F.marke,
      zonen: [{ y0: 49.95, y1: 50.05, klasse: "z-normal" }],
      linien: schwellenLinien(),
      serien: [{ farbe: BLAU, luecke: b.breite * 3, band: b.reihe.map(function (p) { return [p.t, p.lo, p.hi]; }), pts: b.reihe.map(function (p) { return [p.t, p.m]; }), breite: 1.3 }],
      hilfe: "Antippen zeigt den Wert, seitlich ziehen verschiebt den Zeitraum.",
      info: function (t) {
        var best = null; b.reihe.forEach(function (p) { if (!best || Math.abs(p.t - t) < Math.abs(best.t - t)) best = p; });
        if (!best || Math.abs(best.t - t) > b.breite * 3) return zeit(t) + ": keine Daten";
        return "<b>" + zeit(best.t) + "</b> · Mittel " + zahl(best.m, 3) + " Hz · Min " + zahl(best.lo, 3) + " · Max " + zahl(best.hi, 3) + (b.breite > 61000 ? " (je " + dauer(b.breite / 1000) + ")" : "");
      },
      ziehen: function (d) { schiebe(d); }
    });
    $("#f-zeitraum", el).textContent = zeit(w.x0) + " bis " + (F.spanne <= 12 * H1 && new Date(w.x0).toDateString() === new Date(w.x1).toDateString() ? uhr(w.x1) : zeit(w.x1));
    $$("[data-fs]", el).forEach(function (k) { k.setAttribute("aria-pressed", String(F.ende == null && +k.getAttribute("data-fs") * H1 === F.spanne)); });
    $$("[data-ftag]", el).forEach(function (k) { k.setAttribute("aria-pressed", String(F.ende != null && F.spanne === 24 * H1 && Math.abs(F.ende - (+k.getAttribute("data-ftag") + 24 * H1)) < 2 * H1)); });
    zeichneKennzahlen(min, w);
  }
  function kz(n, v, s, klasse) { return '<div class="kz ' + (klasse || "") + '"><span>' + n + "</span><b>" + v + "</b><small>" + (s || "") + "</small></div>"; }
  function zeichneKennzahlen(min, w) {
    var box = $("#f-kz", el); if (!box) return;
    if (!min.length) { box.innerHTML = '<p class="leer">Für diesen Zeitraum gibt es keine Daten.</p>'; return; }
    var n = 0, s = 0, a05 = 0, a10 = 0, a15 = 0, lo = min[0], hi = min[0];
    min.forEach(function (p) { n += p.n; s += p.m * p.n; a05 += p.a05; a10 += p.a10; a15 += p.a15; if (p.lo < lo.lo) lo = p; if (p.hi > hi.hi) hi = p; });
    var M = s / n, q = 0; min.forEach(function (p) { q += p.n * (p.sd * p.sd + (p.m - M) * (p.m - M)); });
    var pz = function (a) { return zahl(a / n * 100, a / n < 0.01 && a ? 2 : 1) + " % der Zeit"; };
    var soll = Math.round((Math.min(w.x1, w.g.bis) - Math.max(w.x0, w.g.von)) / 1000);
    box.innerHTML = '<div class="kz-gitter">' +
      kz("Tiefster Wert", zahl(lo.lo, 3) + " Hz", mhz(lo.lo) + " · " + zeit(lo.t), lo.lo <= 50 - window.Schwellen.freq.gelb / 1000 ? "gelb" : "") +
      kz("Höchster Wert", zahl(hi.hi, 3) + " Hz", mhz(hi.hi) + " · " + zeit(hi.t), hi.hi >= 50 + window.Schwellen.freq.gelb / 1000 ? "gelb" : "") +
      kz("Streuung", zahl(Math.sqrt(q / n) * 1000, 1) + " mHz", "Standardabweichung, Mittel " + zahl(M, 4) + " Hz") +
      kz("Außerhalb ±0,05", dauer(a05), pz(a05)) +
      kz("Außerhalb ±0,10", dauer(a10), pz(a10), a10 ? "gelb" : "gut") +
      kz("Außerhalb ±0,15", dauer(a15), pz(a15), a15 ? "rot" : "gut") + "</div>" +
      '<p class="meta">' + zahl(n) + " Sekundenwerte" + (soll > 0 && n < soll * 0.97 ? " (" + zahl(n / soll * 100) + " % des Zeitraums, Rest fehlt in der Quelle)" : "") + ".</p>";
  }
  function schiebe(d) { var w = fenster(); if (!w) return; var e = w.x1 + d; F.ende = e >= w.g.bis - 30000 ? null : Math.max(w.g.von + F.spanne, e); zeichneVerlauf(); }
  function zoom(f) {
    var w = fenster(); if (!w) return;
    var mitte = F.marke != null && F.marke >= w.x0 && F.marke <= w.x1 ? F.marke : (w.x0 + w.x1) / 2;
    F.spanne = Math.max(6e5, Math.min(w.g.bis - w.g.von, F.spanne * f));
    if (F.ende != null || mitte === F.marke) { var e = mitte + F.spanne / 2; F.ende = e >= w.g.bis ? null : e; }
    zeichneVerlauf();
  }
  function ereignisListe() {
    var box = $("#f-liste", el); if (!box) return;
    var E = N.ereignisse, g = N.grenzen(); if (!E) { box.innerHTML = '<p class="leer">Keine Ereignisdaten.</p>'; return; }
    var liste = F.liste === "aus" ? E.ausschlaege.slice().sort(function (a, b) { return b.t - a.t; }) : E.spruenge.slice().sort(function (a, b) { return Math.abs(b.delta) - Math.abs(a.delta); });
    var zeigen = F.alle ? liste : liste.slice(0, 8);
    var kopf = '<p class="meta">' + (F.liste === "aus" ? "Zeiten, in denen die Frequenz 50 ± 0,1 Hz verlassen hat" : "Größte Änderungen innerhalb von 5 Sekunden, nach Stärke") + " · erfasst: " + (E.tage || []).length + " von 30 Tagen.</p>";
    if (!liste.length) { box.innerHTML = kopf + '<p class="leer">Kein Ereignis in den erfassten Tagen. Das Netz war ruhig.</p>'; return; }
    box.innerHTML = kopf + '<div class="ereignisse">' + zeigen.map(function (e, i) {
      var da = g && e.t * 1000 >= g.von;
      var rot = F.liste === "aus" ? e.grenze >= 150 : false;
      var stufe = F.liste === "aus" ? (rot ? "rot" : "gelb") : "blau";
      var haupt = F.liste === "aus" ? zahl(50 + e.extrem / 1000, 3) + " Hz" : (e.delta > 0 ? "+" : "−") + zahl(Math.abs(e.delta), 0) + " mHz";
      var neben = F.liste === "aus" ? "über ±" + (rot ? "0,15" : "0,1") + " Hz für " + dauer(e.dauer) : "von " + zahl(50 + e.von / 1000, 3) + " auf " + zahl(50 + e.nach / 1000, 3) + " Hz";
      return '<button type="button" class="er ' + stufe + '" style="--i:' + Math.min(i, 10) + '" data-et="' + e.t + '" data-ex="' + (e.t_extrem || e.t + 2) + '"' + (da ? "" : " disabled") + '><i></i><span class="er-t">' + zeit(e.t * 1000, true) + "<small>" + neben + "</small></span><b>" + haupt + "</b></button>";
    }).join("") + "</div>" + (liste.length > 8 ? '<button type="button" class="link" data-falle>' + (F.alle ? "Weniger zeigen" : "Alle " + liste.length + " zeigen") + "</button>" : "");
  }
  function zeichneLupe() {
    var k = $("#f-lupe", el); if (!k) return;
    var s = F.lupe && N.schnipsel(F.lupe);
    k.hidden = !s; if (!s) return;
    var werte = s.filter(function (p) { return p[1] != null; }).map(function (p) { return p[1]; });
    var mn = Math.min.apply(null, werte), mx = Math.max.apply(null, werte), rand = Math.max(0.006, (mx - mn) * 0.15);
    diagramm($("#f-lupe-chart", el), {
      x0: s[0][0], x1: s[s.length - 1][0], y0: mn - rand, y1: mx + rand, hoehe: 190, titel: "Sekundenwerte",
      linien: schwellenLinien(),
      serien: [{ farbe: "#ffffff", pts: s, luecke: 3000, breite: 1.8 }],
      info: function (t) { var p = s[Math.max(0, Math.min(s.length - 1, Math.round((t - s[0][0]) / 1000)))]; return "<b>" + uhr(p[0], true) + "</b> · " + (p[1] == null ? "kein Wert" : zahl(p[1], 3) + " Hz (" + mhz(p[1]) + ")"); }
    });
  }
  function kopfKarte() {
    var k = $("#f-jetzt", el), g = N.grenzen(); if (!k) return;
    if (!g) { k.innerHTML = '<p class="leer">' + (N.fehler ? "Frequenzdaten konnten nicht geladen werden (" + esc(N.fehler) + ")." : "Noch keine Frequenzdaten vorhanden.") + "</p>"; return; }
    var SW = window.Schwellen, frisch = Date.now() - g.bis <= SW.freq.maxAlter, sf = frisch ? SW.freqStufe(SW.freqAbw(g.hz)) : "grau", st = { gruen: ["gruen", "✓", "Normalbereich"], gelb: ["gelb", "!", "leichte Abweichung"], rot: ["rot", "▲", "deutliche Abweichung"], grau: ["grau", "?", "älter als 15 min, nicht bewertet"] }[sf];
    k.innerHTML = '<div class="hero-kopf"><span class="hero-ueber">Letzter Wert</span><span class="ampel ' + st[0] + '"><b aria-hidden="true">' + st[1] + "</b>" + st[2] + "</span></div>" +
      '<div class="gross">' + zahl(g.hz, 3) + "<small>Hz</small></div>" +
      '<p class="meta">' + mhz(g.hz) + " · Stand " + zeit(g.bis, true) + " (" + alter(g.bis) + "). Kein Live-Wert: die Reihe wird etwa stündlich nachgeladen.</p>";
  }
  /* Stundenwechsel-Tracker (v1.5.0): Frequenzsprung rund um jede volle Stunde (Mittel 3 min danach minus 3 min davor), aus den Minutenwerten */
  function stundenwechsel() {
    var box = $("#f-sw", el); if (!box) return;
    var g = N.grenzen(); if (!g) { box.innerHTML = '<p class="hint">Noch keine Daten.</p>'; return; }
    var map = {}; N.minuten(g.von, g.bis).forEach(function (p) { map[Math.round(p.t / 60000)] = p.m; });
    function mw(h, a, b) { var s = 0, n = 0; for (var i = a; i <= b; i++) { var v = map[h + i]; if (v != null) { s += v; n++; } } return n >= 2 ? s / n : null; }
    var liste = [], h0 = Math.ceil((g.von + 5 * 6e4) / H1) * H1;
    for (var t = h0; t <= g.bis - 5 * 6e4; t += H1) {
      var hm = Math.round(t / 6e4), vor = mw(hm, -3, -1), nach = mw(hm, 1, 3);
      if (vor != null && nach != null) liste.push({ t: t, d: (nach - vor) * 1000 });
    }
    if (liste.length < 6) { box.innerHTML = '<p class="hint">Zu wenige Stundenwechsel in den Daten.</p>'; return; }
    var je = []; for (var h = 0; h < 24; h++) je.push({ s: 0, n: 0 });
    liste.forEach(function (x) { var st = new Date(x.t).getHours(); je[st].s += Math.abs(x.d); je[st].n++; });
    var mitt = je.map(function (x) { return x.n ? x.s / x.n : 0; }), mx = Math.max.apply(null, mitt) || 1, top = mitt.indexOf(mx);
    var gesamt = liste.reduce(function (s, x) { return s + Math.abs(x.d); }, 0) / liste.length, letzte = liste.slice(-8).reverse();
    box.innerHTML = '<div class="big">' + zahl(gesamt, 1) + ' <span class="unit">mHz Ø Sprung</span></div><p class="meta" style="margin-top:4px">Mittel der Beträge über ' + liste.length + ' Stundenwechsel; am stärksten um ' + String(top).padStart(2, "0") + ' Uhr (Ø ' + zahl(mx, 1) + ' mHz).</p>' +
      '<div class="sw-bal" role="img" aria-label="Durchschnittlicher Frequenzsprung je Uhrzeit">' + mitt.map(function (v, i) { return '<span class="' + (i === top ? "top" : "") + '" style="--h:' + Math.max(3, v / mx * 100).toFixed(0) + '%" title="' + String(i).padStart(2, "0") + ' Uhr: Ø ' + zahl(v, 1) + ' mHz"></span>'; }).join("") + '</div>' +
      '<div class="sw-ax"><span>0</span><span>6</span><span>12</span><span>18</span><span>24 Uhr</span></div>' +
      '<div class="sw-l">' + letzte.map(function (x) { var neg = x.d < 0; return '<div><span>' + zeit(x.t) + '</span><b class="' + (Math.abs(x.d) >= 30 ? "warn" : "") + '">' + (x.d > 0 ? "+" : x.d < 0 ? "−" : "±") + zahl(Math.abs(x.d), 1) + ' mHz</b><small>≈ ' + zahl(Math.abs(x.d) * 15, 0) + ' MW ' + (neg ? "Fehlmenge" : "Überschuss") + '</small></div>'; }).join("") + '</div>' +
      '<p class="meta">Handelsfahrpläne und Kraftwerksrampen wechseln zur vollen Stunde, deshalb weicht die Frequenz dort oft kurz ab. Gerechnet: Mittel der Minuten +1 bis +3 gegen −3 bis −1. Die Leistung folgt aus der Regelleistungs-Auslegung von rund 15 MW je mHz (3 GW bei 200 mHz); grobe Schätzung.</p>';
  }
  function alles() {
    kopfKarte();
    var g = N.grenzen(); if (!g) return;
    var tage = [], t = new Date(g.bis); t.setHours(0, 0, 0, 0);
    while (t.getTime() + 24 * H1 > g.von && tage.length < 8) { tage.unshift(t.getTime()); t.setDate(t.getDate() - 1); }
    $("#f-tage", el).innerHTML = tage.map(function (x) { return '<button type="button" data-ftag="' + x + '">' + new Date(x).toLocaleDateString("de-DE", { weekday: "short" }) + "<small>" + new Date(x).toLocaleDateString("de-DE", { day: "numeric", month: "numeric" }) + "</small></button>"; }).join("");
    zeichneVerlauf(); zeichneLupe(); ereignisListe(); stundenwechsel();
    var band = $("#f-tage", el); band.scrollLeft = band.scrollWidth;
  }
  function klick(e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.hasAttribute("data-fs")) { F.spanne = +b.getAttribute("data-fs") * H1; F.ende = null; F.marke = null; A().log("bedienung", "Frequenz: " + b.textContent); zeichneVerlauf(); }
    else if (b.hasAttribute("data-ftag")) { F.spanne = 24 * H1; var e1 = +b.getAttribute("data-ftag") + 24 * H1, g = N.grenzen(); F.ende = Math.min(e1, g.bis); F.marke = null; A().log("bedienung", "Frequenz: Tag " + tagKurz(+b.getAttribute("data-ftag"))); zeichneVerlauf(); }
    else if (b.hasAttribute("data-zoom")) { var z = b.getAttribute("data-zoom"); if (z === "+") zoom(0.5); else if (z === "-") zoom(2); else if (z === "l") schiebe(-F.spanne / 2); else if (z === "r") schiebe(F.spanne / 2); }
    else if (b.hasAttribute("data-ym")) { F.ymodus = F.ymodus === "schwellen" ? "daten" : "schwellen"; b.textContent = F.ymodus === "schwellen" ? "Skala: Schwellen" : "Skala: Daten"; zeichneVerlauf(); }
    else if (b.hasAttribute("data-fl")) { F.liste = b.getAttribute("data-fl"); F.alle = false; $$("[data-fl]", el).forEach(function (k) { k.setAttribute("aria-pressed", String(k === b)); }); ereignisListe(); }
    else if (b.hasAttribute("data-falle")) { F.alle = !F.alle; ereignisListe(); }
    else if (b.hasAttribute("data-et")) {
      var te = +b.getAttribute("data-et") * 1000;
      F.spanne = H1 / 2; F.marke = te; var g2 = N.grenzen(); F.ende = Math.min(te + H1 / 4, g2.bis); F.lupe = +b.getAttribute("data-ex");
      A().log("bedienung", "Frequenz-Ereignis " + zeit(te, true));
      zeichneVerlauf(); zeichneLupe();
      $("#f-verlauf", el).scrollIntoView({ block: "start", behavior: A().reduce ? "auto" : "smooth" });
    }
  }
  window.Sichten.frequenz = {
    titel: "Netzfrequenz",
    auf: function (ziel) {
      el = document.createElement("div"); el.className = "sicht";
      el.innerHTML =
        '<section class="kachel st" id="f-jetzt"><p class="sheet-laden">Lädt Frequenzverlauf …</p></section>' +
        '<section class="kachel st" id="f-verlauf"><h3>Verlauf</h3>' +
        '<div class="segment" role="group" aria-label="Zeitraum"><button type="button" data-fs="1">1 h</button><button type="button" data-fs="24">24 h</button><button type="button" data-fs="168">7 Tage</button></div>' +
        '<div class="tagwahl" id="f-tage" role="group" aria-label="Tag wählen"></div>' +
        '<p class="zeitraum" id="f-zeitraum"></p><div id="f-chart"></div>' +
        '<div class="zoomleiste"><button type="button" class="knopf" data-zoom="l" aria-label="früher">‹</button><button type="button" class="knopf" data-zoom="-" aria-label="herauszoomen">−</button><button type="button" class="knopf" data-zoom="+" aria-label="hineinzoomen">+</button><button type="button" class="knopf" data-zoom="r" aria-label="später">›</button><button type="button" class="knopf" data-ym>Skala: ' + (F.ymodus === "schwellen" ? "Schwellen" : "Daten") + "</button></div>" +
        '<p class="legende">Linie: Mittelwert · Fläche: tiefster bis höchster Sekundenwert · grün: Normalbereich ±0,05 Hz · gelb ±0,1 Hz · rot ±0,15 Hz.</p></section>' +
        '<section class="kachel st" id="f-lupe" hidden><h3>Lupe: Sekundenwerte zum Ereignis</h3><div id="f-lupe-chart"></div></section>' +
        '<section class="kachel st"><h3>Kennzahlen im Zeitraum</h3><div id="f-kz"></div></section>' +
        '<section class="kachel st"><h3>Stundenwechsel</h3><div id="f-sw"><p class="sheet-laden">Lädt …</p></div></section>' +
        '<section class="kachel st"><h3>Ereignisse (30 Tage)</h3><div class="segment" role="group" aria-label="Art"><button type="button" data-fl="aus" aria-pressed="' + (F.liste === "aus") + '">Ausschläge</button><button type="button" data-fl="spr" aria-pressed="' + (F.liste === "spr") + '">Sprünge</button></div><div id="f-liste"></div></section>' +
        '<div class="zeilen st"><button type="button" class="zeile" data-sicht="messpunkte"><span class="z-t">Meine Messpunkte<small>Eigene Wechselrichter aus Home Assistant</small></span><span class="z-w">›</span></button></div>' +
        '<p class="meta">Quelle: <a href="https://www.energy-charts.info" rel="noopener">Energy-Charts.info</a> (Fraunhofer ISE), Messpunkt Freiburg, <a href="https://creativecommons.org/licenses/by/4.0/deed.de" rel="noopener">CC BY 4.0</a>; eigene Verdichtung auf Minutenwerte und eigene Ereigniserkennung. Im europäischen Verbundnetz ist die Frequenz praktisch überall gleich. Die Schwellen ±0,1 und ±0,15 Hz sind eigene Marken, keine amtlichen Alarmgrenzen.</p>';
      ziel.appendChild(el);
      el.addEventListener("click", klick);
      F.marke = null; F.lupe = null; F.ende = null; F.alle = false;
      var mein = el;
      N.laden().then(function () { if (el !== mein) return; standAlt = N.index && N.index.stand; alles(); });
    },
    tick: function () { if (!A().neuerLauf) return; var mein = el; N.laden().then(function () { if (el === mein && el && N.index && N.index.stand !== standAlt) { standAlt = N.index.stand; alles(); } }); },
    breite: function () { if (el) { zeichneVerlauf(); zeichneLupe(); } },
    zu: function () { el = null; }
  };
})();
