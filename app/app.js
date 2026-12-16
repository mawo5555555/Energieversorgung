/* Energie Brandenburg · App v1.5.2
 * Rahmen, Navigation, Lage-Seite (Hero, Ampel, Mini-Kacheln, Hinweise), Sheets, Logbuch.
 * Die Detail-Kacheln (render*-Funktionen der alten Seite) kommen aus legacy-render.js (window.LegacyRender).
 * Daten: ../data/*.json (DATA_PFAD ist die einzige Stelle, die beim Umzug von app/ in die Wurzel angepasst wird). */
(function () {
  "use strict";
  var VERSION = "1.5.2";
  var DATA_PFAD = "../data/";
  var L = window.LegacyRender;
  var esc = L.esc, nf = L.nf, nf0 = L.nf0, nf2 = L.nf2, nf3 = L.nf3;
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { } return null; }

  /* ============================== Logbuch ============================== */
  var LOGKEY = "energie.log", eintraege = [];
  try { eintraege = JSON.parse(ls(LOGKEY) || "[]"); if (!Array.isArray(eintraege)) eintraege = []; } catch (e) { eintraege = []; }
  function hms(iso) { var d = new Date(iso); return d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("de-DE"); }
  function log(art, text) {
    eintraege.push({ t: new Date().toISOString(), v: VERSION, a: art, x: String(text).slice(0, 300) });
    if (eintraege.length > 200) eintraege.splice(0, eintraege.length - 200);
    ls(LOGKEY, JSON.stringify(eintraege));
    zeigeLog();
  }
  function logText() { return "Energie Brandenburg " + VERSION + " · Logbuch\n" + eintraege.map(function (e) { return "[" + hms(e.t) + "] v" + e.v + " · " + ({ fehler: "FEHLER", bedienung: "Bedienung", info: "Info" }[e.a] || e.a) + " · " + e.x; }).join("\n"); }
  function zeigeLog() {
    var el = $("#log-ausgabe"); if (!el) return;
    el.innerHTML = eintraege.slice(-80).reverse().map(function (e) { return '<span class="' + (e.a === "fehler" ? "f" : e.a === "bedienung" ? "b" : "") + '">[' + hms(e.t) + "] " + esc(e.x) + "</span>"; }).join("\n") || "Noch keine Einträge.";
  }
  window.addEventListener("error", function (e) { log("fehler", (e.message || "Fehler") + " @" + String(e.filename || "").split("/").pop() + ":" + (e.lineno || 0)); });
  window.addEventListener("unhandledrejection", function (e) { log("fehler", "Promise: " + (e.reason && e.reason.message || e.reason)); });
  function kopieren(text) {
    function fallback() { var ta = document.createElement("textarea"); ta.value = text; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); var ok = false; try { ok = document.execCommand("copy"); } catch (e) { } ta.remove(); return ok; }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
    return Promise.resolve(fallback());
  }
  var toastT;
  function toast(t) { var el = $("#toast"); el.textContent = t; el.classList.add("an"); clearTimeout(toastT); toastT = setTimeout(function () { el.classList.remove("an"); }, 2200); }

  /* ============================== Daten ============================== */
  var ALLE = ["meta", "gas_speicher", "gas_lng", "gas_pipeline", "strom", "frequenz", "kraftstoff", "rohoel", "reichweite", "gas_historie", "wetter", "gas_europa", "gas_anlagen", "gaspreis", "lng_tanks", "gas_umfeld", "gas_vorausschau", "gas_umfeld_vorausschau", "gas_stoerungen", "gas_preisanalyse", "prognose_verlauf", "faktoren_extra", "auslandseinfluss", "massnahmen", "modellpruefung", "verbraucherpreise", "bnetza_gas", "prognose_rueckblick", "netz_umfeld", "pruefschleife", "kalibrierung"];
  var D = {}, TXT = {}, geladen = {}, offlineDat = {}, ladefehler = {};
  function holen(n) {
    return fetch(DATA_PFAD + n + ".json", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      if (r.headers.get("x-energie-cache")) offlineDat[n] = 1; else delete offlineDat[n];
      return r.text();
    }).then(function (t) {
      var neu = TXT[n] !== t; TXT[n] = t; D[n] = JSON.parse(t); delete ladefehler[n]; geladen[n] = 1; return neu;
    }).catch(function (e) {
      if (!ladefehler[n]) log("fehler", "Laden " + n + ".json: " + e.message);
      ladefehler[n] = e.message; if (!(n in D)) D[n] = null; geladen[n] = 1; return false;
    });
  }
  function sicher(files) { return Promise.all(files.filter(function (f) { return !geladen[f]; }).map(holen)); }
  var gerendert = {};
  function dateienFuer(id) { return id === "cFaktoren" ? ALLE : (L.R[id === "cReichBB" ? "cReichDE" : id] || [0, []])[1]; }
  function rendern(id) {
    try {
      if (id === "cFaktoren") L.faktoren(ALLE.map(function (n) { return D[n] || null; }));
      else { var t = L.R[id === "cReichBB" ? "cReichDE" : id]; if (!t) return; t[0].apply(null, t[1].map(function (n) { return D[n]; })); }
    } catch (e) { log("fehler", "Darstellung " + id + ": " + e.message); }
    gerendert[id] = 1; breiteTabellen($("#" + id));
  }
  /* Tabellen mit 5 und mehr Spalten: auf schmalen Telefonen seitlich wischbar statt gequetscht */
  function breiteTabellen(el) {
    $$("table", el).forEach(function (t) {
      if ((t.parentNode.classList && t.parentNode.classList.contains("tabwrap")) || t.querySelector(".mob-aus")) return;
      var r = t.rows && t.rows[0]; if (!r || r.cells.length < 5) return;
      var w = document.createElement("div"); w.className = "tabwrap"; w.tabIndex = 0; w.setAttribute("role", "region"); w.setAttribute("aria-label", "Tabelle, seitlich wischbar");
      t.parentNode.insertBefore(w, t); w.appendChild(t);
    });
  }
  function sorge(ids) {
    var files = []; ids.forEach(function (i) { dateienFuer(i).forEach(function (f) { if (files.indexOf(f) < 0) files.push(f); }); });
    return sicher(files).then(function () { ids.forEach(rendern); });
  }

  /* ============================== Katalog der Detail-Kacheln ============================== */
  var KAT = {
    cSpeicherDE: ["Gasspeicher Deutschland", "de"], cSpeicherBB: ["Gasspeicher Brandenburg", "bb"],
    cHist: ["Füllstand im Jahresvergleich", "de"], cLng: ["LNG-Einspeisung ins Gasnetz", "de"], cPipe: ["Pipeline-Importe nach Herkunft", "de"],
    cEuropa: ["Füllstand im europäischen Vergleich", "de"], cAnlagen: ["Die größten Gasspeicher in Deutschland", "de"], cLngTanks: ["LNG-Terminals: Tankfüllstand und Ausspeisung", "de"],
    cUmfeld: ["Speicher im Umfeld und Ausspeicherleistung", "bb"], cUmfeldVor: ["Vorausschau Brandenburg: Wann wird es kritisch?", "bb"],
    cReichDE: ["Wie lange halten die Gasspeicher?", "de"], cReichBB: ["Wie lange reicht der Vorrat? (Schätzung)", "bb"],
    cEinsp: ["Einspeicherung: Wie viel mehr wäre nötig?", "de"], cRisiko: ["Wahrscheinlichkeiten, Einsparbedarf und Spitzentag", "de"],
    cVersorgung: ["Kann die Versorgung gedeckt werden? Einsparungen und Gasmangel", "de"], cBilanz: ["Verbrauch und Gasbilanz: Plausibilitätsprüfung", "de"],
    cAusland: ["Einfluss des Auslands: Transit und Nachbarländer", "de"], cStoerungen: ["Netzausfälle und Wartung", "de"], cVerstromung: ["Gaskraftwerke: Wetter, Wind und Verstromung", "de"],
    cPreis: ["Börsenstrompreis", "de"], cStrom50: ["Strom in der Regelzone 50Hertz (Brandenburg)", "bb"], cMix: ["Stromerzeugung", "de"], cFreq: ["Aktuelle Netzfrequenz", ""],
    cTtf: ["Erdgaspreis (TTF)", ""], cOel: ["Rohöl Brent", ""], cKraft: ["Preise an Tankstellen", "bb"], cPreise: ["Preisrisiko für Verbraucher: Gaspreis und Warenkorb", "de"],
    cWetter: ["Wetter und Heizbedarf", ""], cUeberblick: ["Szenarien im Überblick (Tabelle)", ""], cVorausschau: ["Vorausschau bis Winterende: Szenarien", "de"],
    cFaktoren: ["Alle Einflussfaktoren auf den Füllstand", ""], cModell: ["Was in die Prognose einfließt", "de"], cPruefung: ["Letzte Modellprüfung", ""],
    cRueckblick: ["Rückblick Winter 2025/26: Wie gut waren die Prognosen?", "de"], cMassnahmen: ["Maßnahmen gegen eine Gasmangellage", "de"]
  };
  var vorrat = $("#vorrat");
  Object.keys(KAT).forEach(function (id) {
    var a = document.createElement("article"); a.className = "kachel"; a.id = id; if (KAT[id][1]) a.setAttribute("data-scope", KAT[id][1]);
    a.innerHTML = "<h3>" + esc(KAT[id][0]) + '</h3><div class="body"><p class="meta">Lädt …</p></div>';
    vorrat.appendChild(a);
  });

  /* ============================== Hilfen: Ikonen, Datum ============================== */
  var IC_WEITER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  var IC_INFO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';
  var IC_WARN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/></svg>';
  var IC_FLAMME = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.5 1.5-3.5 2-5 .8 1.5 1.5 2 2.5 2.2C11 8 11 5.5 12 3z"/></svg>';
  function dn(s) { return Date.parse(s + "T12:00:00Z") / 864e5; }
  function datLang(s) { return new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long" }); }
  function datKurz(s) { return new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "short" }).replace(/\.$/, ""); }
  function heuteTag() { var d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), 12) / 864e5; }
  function tageBis(s) { return Math.round(dn(s) - heuteTag()); }
  function hhmm(ms) { return new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }); }
  var QNAMEN = { "strom_plus.json": "Stromkarte/Strom (Energy-Charts, DWD)", "frequenz.json": "Netzfrequenz", "strom.json": "Strom (SMARD)", "gas_stoerungen.json": "Gas-Störungen (ENTSOG)", "bnetza_gas.json": "Gasimporte (BNetzA)", "strom_prognose.json": "Strom-Prognose (SMARD)", "strom_50hertz.json": "Strom 50Hertz", "weltraumwetter.json": "Weltraumwetter (NOAA)", "frankreich.json": "Frankreich (RTE)", "gas_speicher.json": "Gasspeicher (AGSI)", "gas_vorausschau.json": "Gas-Prognose", "wetter.json": "Wetter", "kraftstoff.json": "Kraftstoff", "gaspreis.json": "Gaspreis (TTF)", "rohoel.json": "Rohöl" };
  function quelleName(k) { return QNAMEN[k] || String(k).replace(/\.json$/, "").replace(/_/g, " "); }
  function uhr(iso) { var d = new Date(iso); if (isNaN(d)) return "–"; var h = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }); return d.toDateString() === new Date().toDateString() ? h + " Uhr" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + " " + h; }

  /* ============================== Lage: Ampel und Szenarien ============================== */
  var NAMEN = { mild: "Mild", normal: "Normal", kalt: "Kalt" }, ADJ = { mild: "milden", normal: "normalen", kalt: "kalten" };
  var FARBE = { mild: "#3ddc84", normal: "#4fb3ff", kalt: "#ff7a8a" };
  var AMPEL_TEXT = { gruen: "Ausreichend", gelb: "Angespannt", rot: "Kritisch", grau: "Unbekannt" }, AMPEL_SYM = { gruen: "✓", gelb: "!", rot: "▲", grau: "?" };
  var SCHWELLE = { gruen: 30, rot: 15 };   // Nutzer-Entscheidung: Grün > 30 %, Gelb 15–30 %, Rot < 15 % oder "kalt" erreicht 0 % vor 1.4.
  var bb = function () { return L.state.scope === "bb"; };
  function lageDaten() {
    var istBB = bb(), v = D.gas_vorausschau, u = D.gas_umfeld_vorausschau, q = istBB ? u : v;
    var sz = q && (istBB ? q.gesamt : q.szenarien);
    var sp = D.gas_speicher, de = sp && sp.deutschland;
    var out = { bb: istBB, q: q, sz: sz, ok: !!(sz && sz.normal && sz.normal.konstant) };
    if (istBB) {
      out.jetzt = u && u.gesamt_kapazitaet_twh ? u.gesamt_gas_twh / u.gesamt_kapazitaet_twh * 100 : null;
      out.ueber = "Speicher im Umfeld Brandenburgs"; out.hist = null;
      out.twh = u && u.gesamt_gas_twh != null ? nf.format(u.gesamt_gas_twh) + " von " + nf.format(u.gesamt_kapazitaet_twh) + " TWh" : "";
    } else {
      out.jetzt = v && v.ausgangslage ? v.ausgangslage.fuellstand_prozent : de ? de.fuellstand_prozent : null;
      out.ueber = "Gasspeicher Deutschland"; out.hist = de && de.verlauf || null;
      out.twh = de ? nf.format(de.gas_twh) + " von " + nf.format(de.kapazitaet_twh) + " TWh" : "";
    }
    out.ziel = q && q.ziel || (v && v.ziel) || { prozent: 30, datum: "2027-02-01" };
    return out;
  }
  function ampelStufe(S) {
    var q = S.q, fd = q && q.ampel;
    if (fd && fd.stufe) {
      var s = String(fd.stufe).toLowerCase().replace(/ü/g, "ue").replace("green", "gruen").replace("yellow", "gelb").replace("red", "rot");
      if (AMPEL_TEXT[s]) return { stufe: s, grund: fd.grund || "", aus: "Daten" };
    }
    if (!S.ok) return { stufe: "grau", grund: "Noch keine Prognose verfügbar.", aus: "" };
    var nm = S.sz.normal.konstant, kt = S.sz.kalt && S.sz.kalt.konstant, p = nm.fuellstand_ziel_tag, zd = datLang(S.ziel.datum);
    var grenze = String(S.ziel.datum).slice(0, 4) + "-04-01", leer = kt && kt.erreicht && kt.erreicht.leer, leerFrueh = leer && leer < grenze;
    var stufe = (p < SCHWELLE.rot || leerFrueh) ? "rot" : p <= SCHWELLE.gruen ? "gelb" : "gruen", g = [];
    g.push("Normaler Winter: " + nf0.format(p) + " % am " + zd + " (Vorgabe " + S.ziel.prozent + " %).");
    if (leerFrueh) g.push("Kalter Winter: Speicher leer ca. " + datLang(leer) + ".");
    return { stufe: stufe, grund: g.join(" "), aus: "berechnet" };
  }
  // Prognoseband: bevorzugt P10 bis P90 aus den Daten, sonst Rückfall (Modellfehler der Rückrechnung, wächst mit der Zeit)
  function bandFuer(S, k, vl) {
    var q = S.q, bn = q && q.band;
    // Format ab Modellversion 11 (_analyse/DATENFORMAT-VORAUSSCHAU.md): band {tage, p10, p50, p90}, unabhängig vom Szenario
    if (bn && bn.tage && bn.p10 && bn.p90 && bn.tage.length > 1 && bn.p10.length === bn.tage.length && bn.p90.length === bn.tage.length)
      return { lo: bn.tage.map(function (t, j) { return [t, bn.p10[j]]; }), hi: bn.tage.map(function (t, j) { return [t, bn.p90[j]]; }), echt: true, neutral: true };
    var c = [q && q.szenarien && q.szenarien[k] && q.szenarien[k].konstant, q && q.szenarien && q.szenarien[k], q && q.gesamt && q.gesamt[k] && q.gesamt[k].konstant, q && q.gesamt && q.gesamt[k], q];
    function arr(x) { return x && x.length > 1 ? x : x && !Array.isArray(x) && x[k] && x[k].length > 1 ? x[k] : null; }
    for (var i = 0; i < c.length; i++) {
      if (!c[i]) continue;
      var lo = arr(c[i].p10), hi = arr(c[i].p90);
      if (lo && hi && lo.length === hi.length) {
        var f = function (a, j) { return Array.isArray(a[j]) ? [a[j][0], a[j][1]] : [vl[j] ? vl[j][0] : null, a[j]]; };
        var L1 = lo.map(function (_, j) { return f(lo, j); }), H1 = hi.map(function (_, j) { return f(hi, j); });
        if (L1.every(function (p) { return p[0]; })) return { lo: L1, hi: H1, echt: true };
      }
    }
    var v = D.gas_vorausschau, err0 = (v && v.rueckrechnung_mittlerer_fehler_pp) || 8, h0 = vl[0] ? dn(vl[0][0]) : heuteTag();
    function wb(s) { return err0 * Math.min(1, Math.max(0, dn(s) - h0) / 82); }
    return { lo: vl.map(function (p) { return [p[0], Math.max(0, p[1] - wb(p[0]))]; }), hi: vl.map(function (p) { return [p[0], Math.min(100, p[1] + wb(p[0]))]; }), echt: false };
  }
  var sel = ls("energie.szenario"); if (!NAMEN[sel]) sel = "normal"; L.state.sel = sel;

  function verlaufSvg(S, k, cw) {
    var W = cw > 100 ? Math.max(300, Math.min(720, Math.round(cw))) : 340, H = W > 560 ? 250 : Math.round(W * 0.56), LL = 26, R = 10, T = 6, B = 20, pw = W - LL - R, ph = H - T - B;
    var vl = {}, ks = ["mild", "normal", "kalt"], hist = S.hist && S.hist.length ? S.hist : null;
    ks.forEach(function (n) { vl[n] = S.sz[n].konstant.verlauf; });
    var first = vl.normal[0][0], last = vl.normal[vl.normal.length - 1][0];
    var t0 = dn(hist ? hist[0][0] : first), end = Date.parse(last.slice(0, 4) + "-04-30T12:00:00Z") / 864e5, t1 = Math.max(dn(last), end);
    var bd = bandFuer(S, k, vl[k]), mx = 0;
    ks.forEach(function (n) { vl[n].forEach(function (p) { mx = Math.max(mx, p[1]); }); }); if (hist) hist.forEach(function (p) { mx = Math.max(mx, p[1]); }); bd.hi.forEach(function (p) { mx = Math.max(mx, p[1]); });
    var ymax = Math.max(50, Math.ceil((mx + 2) / 10) * 10);
    function X(s) { return LL + (dn(s) - t0) / (t1 - t0) * pw; }
    function Y(v) { return T + (ymax - Math.min(ymax, Math.max(0, v))) / ymax * ph; }
    function pd(pts) { return pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" "); }
    var g = '<rect class="zone" x="' + LL + '" y="' + Y(20).toFixed(1) + '" width="' + pw + '" height="' + (Y(0) - Y(20)).toFixed(1) + '"/>';
    for (var y = 0; y <= ymax; y += 20) g += '<line class="gitter" x1="' + LL + '" x2="' + (W - R) + '" y1="' + Y(y).toFixed(1) + '" y2="' + Y(y).toFixed(1) + '"/><text x="' + (LL - 4) + '" y="' + (Y(y) + 3).toFixed(1) + '" text-anchor="end">' + y + "</text>";
    var d0 = new Date(t0 * 864e5);
    for (var c = 1; c <= 8; c++) {
      var mm = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + c, 1, 12)); if (mm.getTime() / 864e5 > t1) break;
      var ms = mm.toISOString().slice(0, 10); g += '<line class="gitter" x1="' + X(ms).toFixed(1) + '" x2="' + X(ms).toFixed(1) + '" y1="' + (Y(0) - 3).toFixed(1) + '" y2="' + Y(0).toFixed(1) + '"/><text x="' + (X(ms) + 2).toFixed(1) + '" y="' + (H - 5) + '">' + ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"][mm.getUTCMonth()] + "</text>";
    }
    g += '<line class="marke20" x1="' + LL + '" x2="' + (W - R) + '" y1="' + Y(20).toFixed(1) + '" y2="' + Y(20).toFixed(1) + '"/>';
    var zp = S.ziel.prozent, zx = X(S.ziel.datum);
    g += '<line class="ziel30" x1="' + LL + '" x2="' + (W - R) + '" y1="' + Y(zp).toFixed(1) + '" y2="' + Y(zp).toFixed(1) + '"/><text x="' + (W - R - 2) + '" y="' + (Y(zp) - 3).toFixed(1) + '" text-anchor="end" style="fill:var(--gelb)">Vorgabe ' + zp + " %</text>";
    g += '<line class="gitter" x1="' + zx.toFixed(1) + '" x2="' + zx.toFixed(1) + '" y1="' + T + '" y2="' + Y(0).toFixed(1) + '" stroke-dasharray="2 3"/>';
    var bp = bd.hi.map(function (p, i) { return X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); }).concat(bd.lo.slice().reverse().map(function (p) { return X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); }));
    g += '<polygon class="band" points="' + bp.join(" ") + '" fill="' + (bd.neutral ? "#9db4d6" : FARBE[k]) + '" opacity="' + (bd.neutral ? ".2" : ".17") + '"/>';
    var anschluss = hist ? [hist[hist.length - 1]] : [];
    if (hist) g += '<path class="linie ist zeichnen" pathLength="1" stroke-width="1.8" d="' + pd(hist) + '"/>';
    ks.forEach(function (n) { if (n === k) return; g += '<path class="linie" stroke="' + FARBE[n] + '" stroke-width="1.2" opacity=".42" d="' + pd(anschluss.concat(vl[n])) + '"/>'; });
    g += '<path class="linie zeichnen" pathLength="1" stroke="' + FARBE[k] + '" stroke-width="2.8" d="' + pd(anschluss.concat(vl[k])) + '"/>';
    var er = S.sz[k].konstant.erreicht || {}, zt = S.sz[k].konstant.fuellstand_ziel_tag, mk = "";
    function lab(x, y, t, col, ax) { ax = ax || (x > W - 70 ? "end" : x < LL + 40 ? "start" : "middle"); return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + ax + '" style="fill:' + col + ';font-weight:700;font-size:11px">' + t + "</text>"; }
    if (zt != null) { mk += '<circle class="punkt" cx="' + zx.toFixed(1) + '" cy="' + Y(zt).toFixed(1) + '" r="4" fill="' + FARBE[k] + '" stroke="#07090c" stroke-width="1.5"/>' + lab(zx - 6, Y(zt) - 7, datKurz(S.ziel.datum) + ": " + nf0.format(zt) + " %", FARBE[k], "end"); }
    if (er["20"]) mk += '<circle class="punkt" cx="' + X(er["20"]).toFixed(1) + '" cy="' + Y(20).toFixed(1) + '" r="4.2" fill="var(--rot)" stroke="#07090c" stroke-width="1.5"/>' + lab(X(er["20"]) + 3, Y(20) + 15, datKurz(er["20"]), "var(--rot)", "start");
    if (er.leer) mk += '<circle class="punkt" cx="' + X(er.leer).toFixed(1) + '" cy="' + Y(0).toFixed(1) + '" r="3.6" fill="' + FARBE[k] + '" stroke="#07090c" stroke-width="1.5"/>' + lab(X(er.leer), Y(0) - 6, "leer " + datKurz(er.leer), FARBE[k]);
    var h0 = anschluss.length ? anschluss[0] : vl[k][0];
    mk += '<circle class="heute" cx="' + X(h0[0]).toFixed(1) + '" cy="' + Y(h0[1]).toFixed(1) + '" r="3.4" fill="#fff"/>';
    return { svg: '<svg class="verlauf" viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Verlauf des Füllstands bis April: heute ' + nf.format(S.jetzt) + " Prozent, Szenario " + NAMEN[k] + '">' + g + mk + "</svg>", echt: bd.echt };
  }

  /* Einordnung unter der Ampel: Wie viele von 17 Wintern laufen leer, Annahme Importe; Kälte-Wahrscheinlichkeit (nur Deutschland) */
  function einordnung(S) {
    var v = D.gas_vorausschau, h = "";
    if (S.bb || !v) return "";
    if (v.leer_winter) h += '<p class="legende einordnung"><strong>Einordnung:</strong> ' + esc(v.leer_winter) + (v.unter30_winter ? "; " + esc(v.unter30_winter) : "") + ". " + esc(v.winter_hinweis || "Annahme: Importe bleiben gleich; in Wirklichkeit reagiert der Markt.") + "</p>";
    h += L.kaelteHtml(v.kaelte_wahrscheinlichkeit);
    return h;
  }
  var heroAnim = true;   // nur beim Start, bei Szenario-/Ansichtswechsel animieren, nicht bei Datenauffrischung
  function zaehle(el, ziel, dauer) {
    if (reduce || !heroAnim) { el.textContent = nf.format(ziel); return; }
    var t0 = performance.now();
    (function step(t) { var f = Math.min(1, (t - t0) / dauer), e = 1 - Math.pow(1 - f, 3); el.textContent = nf.format(ziel * e); if (f < 1) requestAnimationFrame(step); else el.textContent = nf.format(ziel); })(t0);
  }
  function renderHero() {
    var el = $("#hero"); if (!el) return;
    var S = lageDaten(), A = ampelStufe(S), k = sel;
    var sp = S.jetzt;
    el.setAttribute("data-ampel", A.stufe);
    el.classList.toggle("statisch", !heroAnim);
    if (sp == null) { el.innerHTML = '<div class="hero-kopf"><span class="hero-ueber">Gasvorrat bis Winterende<small>' + esc(S.ueber) + '</small></span></div><p class="leer" style="margin-top:12px">' + (Object.keys(ladefehler).length ? "Daten konnten nicht geladen werden." : "Daten werden geladen …") + "</p>"; return; }
    var satz = "", chips = "", legende = "", chart = { svg: "", echt: false };
    if (S.ok) {
      var s = S.sz[k].konstant, er = s.erreicht || {};
      if (er["20"]) { var t = tageBis(er["20"]); satz = "Im " + ADJ[k] + " Winter unter 20 % ab <b class=\"r\">" + datLang(er["20"]) + "</b>" + (t >= 0 ? " (in " + t + " Tagen)" : ""); }
      else satz = "Im " + ADJ[k] + " Winter bleibt der Speicher bis Winterende <b class=\"g\">über 20 %</b>";
      if (er.leer) satz += ", leer ca. " + datLang(er.leer);
      satz += ".";
      var w = D.wetter, tt = w && (S.bb ? w.brandenburg : w.deutschland);
      if (tt && w.heute_index != null) { var sl = tt.slice(w.heute_index, w.heute_index + 7).filter(function (x) { return x != null; }); if (sl.length) chips += '<span class="chip">Heizbedarf: Ø ' + nf0.format(sl.reduce(function (a, b) { return a + b; }, 0) / sl.length) + " °C, nächste 7 Tage</span>"; }
      try { chart = verlaufSvg(S, k, el.clientWidth - 32); } catch (e) { log("fehler", "Verlauf: " + e.message); }
      legende = '<p class="legende">Rot: unter 20 % · gelb gestrichelt: Vorgabe ' + S.ziel.prozent + " % · Fläche: " + (chart.echt ? "Bandbreite P10 bis P90 über alle Wetterjahre" : "Unsicherheit (Modellfehler, wächst mit der Zeit)") + ".</p>" + (A.grund ? '<p class="legende"><strong style="color:var(--ampel)">Ampel ' + AMPEL_TEXT[A.stufe].toLowerCase() + ":</strong> " + esc(A.grund) + "</p>" : "") + einordnung(S);
    } else satz = "Noch keine Prognose verfügbar. Gezeigt wird nur der aktuelle Füllstand.";
    var seg = ["mild", "normal", "kalt"].map(function (n) { return '<button type="button" data-k="' + n + '" aria-pressed="' + (n === k) + '"><i style="background:' + FARBE[n] + '"></i>' + NAMEN[n] + "</button>"; }).join("");
    el.innerHTML =
      '<div class="hero-kopf"><span class="hero-ueber">Gasvorrat bis Winterende<small>' + esc(S.ueber) + '</small></span><span class="ampel ' + A.stufe + '"><b aria-hidden="true">' + AMPEL_SYM[A.stufe] + "</b>" + AMPEL_TEXT[A.stufe] + "</span></div>" +
      '<div class="hero-zahl"><div class="ring"><svg viewBox="0 0 100 100" aria-hidden="true"><circle class="spur" cx="50" cy="50" r="44"/><circle class="fuell" cx="50" cy="50" r="44" pathLength="100"/></svg><div class="flamme">' + IC_FLAMME + '</div></div>' +
      '<div class="hero-text"><div class="gross" aria-label="Füllstand ' + nf.format(sp) + ' Prozent"><span id="hero-zahl">' + nf.format(sp) + '</span><small>%</small></div><div class="hero-sub">' + esc(S.twh) + "</div></div></div>" +
      '<p class="hero-satz">' + satz + "</p>" + '<div>' + chips + "</div>" +
      (S.ok ? '<div class="segment" role="group" aria-label="Winter-Szenario">' + seg + "</div>" + chart.svg + legende +
        '<button type="button" class="link" data-oeffne="cUeberblick">Alle Szenarien im Detail ›</button>' : "");
    var f = $(".ring .fuell", el), pct = Math.max(0, Math.min(100, sp));
    if (!heroAnim || reduce) f.style.strokeDashoffset = String(100 - pct); else { void f.getBoundingClientRect(); requestAnimationFrame(function () { f.style.strokeDashoffset = String(100 - pct); }); }
    zaehle($("#hero-zahl", el), sp, 1000);
  }

  var rzT, rzB = 0, breiteAlt = window.innerWidth;
  window.addEventListener("resize", function () { clearTimeout(rzT); rzT = setTimeout(function () { if (window.innerWidth === breiteAlt) return; breiteAlt = window.innerWidth; var w = Math.round($("#hero") ? $("#hero").clientWidth / 40 : 0); if (sicht && sicht.breite) sicht.breite(); if (w && w !== rzB && aktuell === "lage") { rzB = w; var h = heroAnim; heroAnim = false; renderHero(); heroAnim = h; } }, 250); });

  /* ---------- Mini-Kacheln ---------- */
  function miniSpark(vals) {
    vals = vals.filter(function (x) { return x != null && isFinite(x); }); if (vals.length < 2) return "";
    var mn = Math.min.apply(null, vals), mx = Math.max.apply(null, vals); if (mx - mn < 1e-9) { mn -= 1; mx += 1; }
    var n = vals.length, d = vals.map(function (v, i) { return (i ? "L" : "M") + (i / (n - 1) * 200).toFixed(1) + " " + (27 - (v - mn) / (mx - mn) * 24).toFixed(1); }).join(" ");
    return '<svg class="sp" viewBox="0 0 200 30" aria-hidden="true"><path pathLength="1" d="' + d + '"/></svg>';
  }
  function mk(titel, wert, einheit, sub, subKlasse, extra, ziel) {
    return '<button type="button" class="mk st" ' + ziel + '><span class="m-t">' + esc(titel) + '</span><span class="m-w">' + wert + (einheit ? " <small>" + einheit + "</small>" : "") + '</span><span class="m-s ' + (subKlasse || "") + '">' + sub + "</span>" + (extra || "") + "</button>";
  }
  function renderMini() {
    var el = $("#mini"); if (!el) return;
    var S = lageDaten(), h = [], sp = D.gas_speicher, rw = D.reichweite;
    // 1 Ziel am 1. Februar
    if (S.ok) {
      var zt = S.sz[sel].konstant.fuellstand_ziel_tag, diff = zt - S.ziel.prozent;
      h.push(mk("Ziel " + datKurz(S.ziel.datum), nf0.format(zt), "%", diff >= 0 ? "Vorgabe " + S.ziel.prozent + " % erreicht" : "Vorgabe " + S.ziel.prozent + " % verfehlt um " + nf0.format(-diff) + " Punkte", diff >= 0 ? "gut" : zt >= SCHWELLE.rot ? "mittel" : "schlecht", "", 'data-oeffne="cUeberblick"'));
    } else h.push(mk("Ziel", "–", "", "Keine Prognose", "", "", 'data-oeffne="cUeberblick"'));
    // 2 Netto-Abfluss
    var r0 = rw && (S.bb ? rw.brandenburg && rw.brandenburg[0] : rw.deutschland), verl = S.bb ? sp && sp.brandenburg && sp.brandenburg[0] && sp.brandenburg[0].verlauf : sp && sp.deutschland && sp.deutschland.verlauf;
    if (r0 && r0.netto_7t_gwh != null) {
      var netto = r0.netto_7t_gwh, abfl = netto > 0;
      h.push(mk(abfl ? "Netto-Abfluss" : "Netto-Zufluss", (abfl ? "−" : "+") + (S.bb ? nf.format(Math.abs(netto)) : nf2.format(Math.abs(netto) / 1000)), S.bb ? "GWh/Tag" : "TWh/Tag", "Ø der letzten 7 Tage", "", verl ? miniSpark(verl.map(function (p) { return p[1]; })) : "", 'data-s="gas"'));
    } else h.push(mk("Netto-Abfluss", "–", "", "keine Daten", "", "", 'data-s="gas"'));
    // 3 Strompreis (DE) / Diesel (BB)
    var st = D.strom, kr = D.kraftstoff;
    if (!S.bb) {
      var pa = st && st.preis_aktuell, pAkt = pa && pa.eur_mwh != null ? pa.eur_mwh : st && st.preis_eur_mwh;
      if (pAkt != null) {
        var pv = (st.preis_verlauf || []).map(function (p) { return p[1]; }), art = pa && /viertel/i.test(pa.aufloesung || "") ? "Viertelstundenpreis" : "Stundenmittel";
        h.push(mk("Strompreis jetzt", nf.format(pAkt), "€/MWh", art + (pa && pa.zeit_ms ? " ab " + hhmm(pa.zeit_ms) + " Uhr" : "") + (st.preis_morgen && st.preis_morgen.mittel != null ? " · morgen Ø " + nf0.format(st.preis_morgen.mittel) : ""), "", miniSpark(pv), 'data-s="strom"'));
      } else h.push(mk("Strompreis", "–", "", "keine Daten", "", "", 'data-s="strom"'));
    } else if (kr && kr.preise && kr.preise.diesel) {
      h.push(mk("Diesel", nf3.format(kr.preise.diesel.median), "€/l", "E10 " + nf3.format(kr.preise.e10.median) + " €/l (Median)", "", miniSpark((kr.verlauf || []).map(function (p) { return p[1] && p[1].diesel; })), 'data-s="preise"'));
    } else h.push(mk("Diesel", "–", "", "keine Daten", "", "", 'data-s="preise"'));
    // 4 Frequenz
    var fq = D.frequenz;
    if (fq && fq.hz != null) {
      var SW = window.Schwellen, fst = SW.freqStufeDatei(fq), ft = SW.freqZeit(fq), pos = Math.max(0, Math.min(100, (fq.hz - 49.8) / 0.4 * 100));
      var ftxt = { gruen: "im Normalbereich", gelb: "leichte Abweichung", rot: "deutliche Abweichung", grau: "nicht aktuell, nicht bewertet" }[fst];
      h.push(mk("Netzfrequenz", nf3.format(fq.hz), "Hz", ftxt + " · " + (ft ? hhmm(ft) + " Uhr" : "Zeit unbekannt"), { gruen: "gut", gelb: "mittel", rot: "schlecht", grau: "" }[fst], '<span class="skala" aria-hidden="true"><i style="left:' + pos.toFixed(1) + '%"></i></span>', 'data-sicht="frequenz"'));
    } else h.push(mk("Netzfrequenz", "–", "", "keine Daten", "", "", 'data-sicht="frequenz"'));
    el.innerHTML = h.join("");
    $$(".mk", el).forEach(function (b, i) { b.style.setProperty("--i", i + 2); });
  }

  /* ---------- Hinweisstreifen ---------- */
  function renderHinweise() {
    var el = $("#hinweise"); if (!el) return;
    var S = lageDaten(), l = [], m = D.meta, A = ampelStufe(S);
    if (m && m.letzter_lauf) { var alter = (Date.now() - Date.parse(m.letzter_lauf)) / 36e5; if (alter > 6) l.push({ p: 1, k: "warn", t: "Letzter Datenabruf vor " + nf0.format(alter) + " Stunden. Die Werte können veraltet sein." }); }
    if (Object.keys(offlineDat).length) l.push({ p: 0, k: "warn", t: "Offline-Stand: Gezeigt werden zuletzt gespeicherte Daten." });
    var fk = S.ok && S.sz.kalt.konstant.erreicht && S.sz.kalt.konstant.erreicht.leer;
    if (S.ok && fk && A.stufe !== "rot") l.push({ p: 4, k: "warn", t: "Im kalten Winter wäre der Speicher ca. " + datLang(fk) + " leer.", o: "cUeberblick" });
    var sg = D.gas_stoerungen;
    if (!S.bb && sg && sg.ungeplant > 0) l.push({ p: 5, k: "", t: sg.ungeplant + " ungeplante Netzmeldungen (eingeschränkte Transportkapazität, zusammen " + nf0.format(sg.ungeplant_summe_gwh != null ? sg.ungeplant_summe_gwh : sg.summe_nicht_verfuegbar_gwh) + " GWh/Tag)" + (sg.dauerregeln ? "; dazu " + sg.dauerregeln + " Dauerregeln, nicht mitgezählt." : "."), o: "cStoerungen" });
    else if (!S.bb && sg && sg.dauerregeln > 0) l.push({ p: 9, k: "", t: sg.dauerregeln + " Dauerregeln bei den Gasmeldungen (mehrjährige Standardtexte zu Auktionen), kein aktueller Vorfall.", o: "cStoerungen" });
    var fq = D.frequenz, fS = window.Schwellen.freqStufeDatei(fq);
    if (fq && (fS === "gelb" || fS === "rot")) l.push({ p: fS === "rot" ? 2 : 3, k: "warn", t: "Netzfrequenz weicht " + (fS === "rot" ? "stark" : "leicht") + " ab: " + nf3.format(fq.hz) + " Hz um " + hhmm(window.Schwellen.freqZeit(fq)) + " Uhr.", v: "frequenz" });
    var qf = D.meta && D.meta.quellen_fehler; if (qf && qf.length) l.push({ p: 2, k: "warn", t: qf.length + " Datenquelle" + (qf.length > 1 ? "n" : "") + " ohne frische Daten (" + qf.slice(0, 3).map(quelleName).join(", ") + (qf.length > 3 ? " …" : "") + "). Angezeigt wird der letzte gute Stand.", s: "mehr" });
    var w = D.wetter, tt = w && (S.bb ? w.brandenburg : w.deutschland);
    if (tt && w.heute_index != null) { var sl = tt.slice(w.heute_index, w.heute_index + 7).filter(function (x) { return x != null; }); if (sl.length) { var av = sl.reduce(function (a, b) { return a + b; }, 0) / sl.length; if (av < 0) l.push({ p: 4, k: "warn", t: "Frost in den nächsten 7 Tagen (Ø " + nf0.format(av) + " °C): mehr Heizbedarf, höhere Ausspeicherung.", o: "cWetter" }); } }
    l.sort(function (a, b) { return a.p - b.p; }); l = l.slice(0, 3);
    if (!l.length) l.push({ p: 9, k: "", t: "Keine besonderen Hinweise.", leer: 1 });
    el.innerHTML = '<div class="hw-kopf">Heute wichtig</div>' + l.map(function (x) {
      var att = x.o ? ' data-oeffne="' + x.o + '"' : x.v ? ' data-sicht="' + x.v + '"' : x.s ? ' data-s="' + x.s + '"' : "";
      return '<button type="button" class="hw ' + x.k + '"' + att + (x.leer ? ' tabindex="0"' : "") + ">" + (x.k ? IC_WARN : IC_INFO) + '<span class="hw-t">' + esc(x.t) + "</span></button>";
    }).join("");
  }
  function renderLage() { renderHero(); renderMini(); renderHinweise(); window.Risiko.kachel(); window.StromPlus.kopf(); }

  /* ============================== Seiten ============================== */
  var SEITEN = ["lage", "gas", "strom", "ausfall", "karte", "preise", "mehr"], TABS = ["lage", "gas", "strom", "ausfall", "mehr"], aktuell = null, seitenGebaut = {};
  function tabVon(s) { return s === "preise" ? "mehr" : s === "karte" ? "strom" : s; }   // Preise hat keinen eigenen Reiter mehr (unter „Mehr“); #preise und data-s="preise" funktionieren weiter
  var TITEL = { lage: "Lage", gas: "Gas", strom: "Strom", ausfall: "Ausfälle", karte: "Stromkarte", preise: "Preise", mehr: "Mehr" };
  var ZEILEN = {   // Sheets: [ids], Titel, Untertitel, Scope
    europa: [["cEuropa"], "Europa im Vergleich", "Füllstand der Länder", "de"],
    anlagen: [["cAnlagen"], "Größte Speicher", "Anlagen in Deutschland", "de"],
    lngtanks: [["cLngTanks"], "LNG-Terminals", "Tankfüllstand und Ausspeisung", "de"],
    umfeld: [["cUmfeld"], "Speicher im Umfeld", "Ausspeicherleistung", "bb"],
    umfeldvor: [["cUmfeldVor"], "Vorausschau Brandenburg", "Wann wird es kritisch?", "bb"],
    reichde: [["cReichDE"], "Reichweite der Speicher", "Wie lange halten sie?", "de"],
    reichbb: [["cReichBB"], "Reichweite Brandenburg", "Schätzung", "bb"],
    einsp: [["cEinsp"], "Einspeicherung", "Wie viel mehr wäre nötig?", "de"],
    risiko: [["cRisiko", "cVersorgung"], "Risiko und Einsparbedarf", "Wahrscheinlichkeiten, Einsparung, Gasmangel", "de"],
    bilanz: [["cBilanz"], "Verbrauch und Bilanz", "Plausibilitätsprüfung", "de"],
    ausland: [["cAusland"], "Einfluss des Auslands", "Transit und Nachbarländer", "de"],
    stoerungen: [["cStoerungen"], "Netzausfälle und Wartung", "Meldungen der Netzbetreiber", "de"],
    verstromung: [["cVerstromung"], "Gaskraftwerke und Wind", "Verstromung im Winter", "de"],
    wetter: [["cWetter"], "Wetter und Heizbedarf", "Temperaturen, 7 Tage zurück und 14 voraus", ""],
    tabelle: [["cUeberblick"], "Szenarien im Überblick", "Tabelle: wann 20 % und 0 %", ""],
    szenarien: [["cVorausschau"], "Szenarien bis Winterende", "Rückrechnung, Extremwinter, ohne Importe", "de"],
    faktoren: [["cFaktoren"], "Alle Einflussfaktoren", "Was den Füllstand bewegt", ""],
    modell: [["cModell"], "Was in die Prognose einfließt", "Modellannahmen", "de"],
    pruefung: [["cPruefung"], "Letzte Modellprüfung", "Wie gut ist das Modell?", ""],
    rueckblick: [["cRueckblick"], "Rückblick Winter 2025/26", "Prognosegüte", "de"],
    massnahmen: [["cMassnahmen"], "Maßnahmen gegen Mangellage", "Möglichkeiten und Erfahrungen", "de"]
  };
  var SEITENBAU = {
    ausfall: function (s) { window.Ausfall.bauen(s); },
    karte: function (s) { window.Karte.bauen(s); },
    lage: function (s) {
      s.innerHTML = '<div class="lagekopf st" id="lagekopf" style="--i:0"></div><div class="lage"><section class="kachel hero st" id="hero" data-ampel="grau" style="--i:0"></section><div class="seitlich"><button type="button" class="risiko-kachel st" id="risiko-kachel" data-sicht="risiko" data-ampel="grau" style="--i:1"></button><div class="mini" id="mini"></div><div class="hinweise st" id="hinweise" style="--i:6"></div></div></div>';
    },
    gas: function (s) {
      s.innerHTML = "<h2 class=\"st\">Gas</h2><p class=\"unter st\">Speicher, Angebot und Hintergründe.</p>";
      slot(s, "cSpeicherDE"); slot(s, "cSpeicherBB"); slot(s, "cHist");
      var r = div("raster zwei"); s.appendChild(r); slot(r, "cLng"); slot(r, "cPipe");
      s.appendChild(abschn("Prognosegüte")); sichtZeilen(s, [["treffsicherheit", "Treffsicherheit", "Wie gut waren die Vorhersagen?"]]);
      s.appendChild(abschn("Details")); zeilen(s, ["europa", "anlagen", "lngtanks", "umfeld", "umfeldvor", "reichde", "reichbb", "einsp", "risiko", "bilanz", "ausland", "stoerungen", "verstromung"]);
    },
    strom: function (s) {
      s.innerHTML = "<h2 class=\"st\">Strom</h2><p class=\"unter st\">Börse, Erzeugung und Netzfrequenz.</p>";
      navZeilen(s, [["karte", "Stromkarte", "Großanlagen, Grenzflüsse, Wetterwarnungen"]]);
      sichtZeilen(s, [["frequenz", "Netzfrequenz", "Verlauf über 7 Tage, Sprünge und Ereignisse"], ["messpunkte", "Meine Messpunkte", "Eigene Wechselrichter aus Home Assistant"], ["risiko", "Blackout-Risiko", "Stufe mit Gründen je Anzeige"]]);
      slot(s, "cStrom50");
      var r = div("raster zwei"); s.appendChild(r); slot(r, "cPreis"); slot(r, "cFreq");
      var n = div("kachel st nur-de"); n.setAttribute("data-scope", "bb"); n.innerHTML = "<span>Strompreis und Erzeugungsmix gibt es nur für Deutschland insgesamt. Für Brandenburg zeigt die Kachel „Regelzone 50Hertz“ den Strom vor Ort.</span>"; n.appendChild(knopf("Zu Deutschland wechseln", function () { setzeScope("de"); })); r.insertBefore(n, r.firstChild);
      window.StromPlus.bauenStrom(s); s.appendChild(abschn("Details", "de")); zeilen(s, ["verstromung"]);
      navZeilen(s, [["preise", "Preise", "Erdgas (TTF), Rohöl, Kraftstoff, Verbraucherpreise"]]);
    },
    preise: function (s) {
      s.innerHTML = "<h2 class=\"st\">Preise</h2><p class=\"unter st\">Erdgas, Rohöl, Kraftstoff und Verbraucherpreise.</p>";
      var r = div("raster zwei"); s.appendChild(r); slot(r, "cTtf"); slot(r, "cOel"); slot(r, "cKraft");
      slot(s, "cPreise");
      var n = div("kachel st nur-de"); n.setAttribute("data-scope", "bb"); n.innerHTML = "<span>Das Preisrisiko für Verbraucher (Gaspreis, Warenkorb) gibt es nur für Deutschland insgesamt.</span>"; n.appendChild(knopf("Zu Deutschland wechseln", function () { setzeScope("de"); })); s.appendChild(n);
    },
    mehr: function (s) {
      s.innerHTML = "<h2 class=\"st\">Mehr</h2><p class=\"unter st\">Wetter, Modell, Quellen und Einstellungen.</p>";
      s.appendChild(abschn("Preise")); navZeilen(s, [["preise", "Preise", "Erdgas (TTF), Rohöl, Kraftstoff, Verbraucherpreise"]]);
      s.appendChild(abschn("Blackout-Vorsorge")); sichtZeilen(s, [["vorsorge", "Vorsorge-Checkliste", "Vorräte und Ausrüstung abhaken"], ["region", "Region", "Oberhavel, Brandenburg, Deutschland"], ["messpunkte", "Home Assistant", "Eigene Messpunkte verbinden"]]);
      s.appendChild(abschn("Wetter")); zeilen(s, ["wetter"]);
      s.appendChild(abschn("Prognose und Modell")); sichtZeilen(s, [["treffsicherheit", "Treffsicherheit", "Fehler, Band und Selbstkorrektur"]]); zeilen(s, ["tabelle", "szenarien", "faktoren", "modell", "pruefung", "rueckblick", "massnahmen"]);
      s.appendChild(abschn("Datenstand je Quelle")); s.appendChild(kachelHtml('<div id="quellenstand"><p class="meta">Lädt …</p></div>'));
      s.appendChild(abschn("Quellen und Lizenzen")); s.appendChild(quellenKachel());
      s.appendChild(abschn("Optionen")); s.appendChild(optionenKachel());
      s.appendChild(abschn("Logbuch")); s.appendChild(logKachel());
      s.appendChild(abschn("Version")); s.appendChild(versionKachel());
    }
  };
  function div(c) { var d = document.createElement("div"); d.className = c; return d; }
  function abschn(t, sc) { var h = document.createElement("div"); h.className = "abschnitt st"; h.textContent = t; if (sc) h.setAttribute("data-scope", sc); return h; }
  function knopf(t, f) { var b = document.createElement("button"); b.type = "button"; b.className = "knopf"; b.textContent = t; b.addEventListener("click", f); return b; }
  function slot(parent, id) { var a = document.getElementById(id); a.classList.add("st"); parent.appendChild(a); }
  function zeilen(parent, keys) {
    var w = div("zeilen st");
    keys.forEach(function (k) {
      var z = ZEILEN[k], b = document.createElement("button"); b.type = "button"; b.className = "zeile"; b.setAttribute("data-zeile", k); if (z[3]) b.setAttribute("data-scope", z[3]);
      b.innerHTML = '<span class="z-t">' + esc(z[1]) + "<small>" + esc(z[2]) + "</small></span>" + IC_WEITER; w.appendChild(b);
    });
    var scs = keys.map(function (k) { return ZEILEN[k][3]; }); if (scs[0] && scs.every(function (x) { return x === scs[0]; })) w.setAttribute("data-scope", scs[0]);
    parent.appendChild(w);
  }
  function sichtZeilen(parent, liste) {
    var w = div("zeilen st");
    liste.forEach(function (z) {
      var b = document.createElement("button"); b.type = "button"; b.className = "zeile"; b.setAttribute("data-sicht", z[0]);
      b.innerHTML = '<span class="z-t">' + esc(z[1]) + "<small>" + esc(z[2]) + "</small></span>" + IC_WEITER; w.appendChild(b);
    });
    parent.appendChild(w);
  }
  function navZeilen(parent, liste) {   // Zeilen, die zu einem Reiter springen (data-s)
    var w = div("zeilen st");
    liste.forEach(function (z) { var b = document.createElement("button"); b.type = "button"; b.className = "zeile"; b.setAttribute("data-s", z[0]); b.innerHTML = '<span class="z-t">' + esc(z[1]) + "<small>" + esc(z[2]) + "</small></span>" + IC_WEITER; w.appendChild(b); });
    parent.appendChild(w);
  }
  function kachelHtml(inner, extra) { var d = div("kachel st" + (extra ? " " + extra : "")); d.innerHTML = inner; return d; }
  function quellenKachel() {
    return kachelHtml('<ul class="plain quellen">' +
      '<li><strong>Gasspeicher und LNG:</strong> <a href="https://agsi.gie.eu" rel="noopener">Gas Infrastructure Europe (GIE), AGSI+</a> und <a href="https://alsi.gie.eu" rel="noopener">ALSI</a> <span class="pflicht">Quellenangabe Pflicht</span></li>' +
      '<li><strong>Pipelines und LNG-Einspeisung:</strong> <a href="https://transparency.entsog.eu" rel="noopener">ENTSOG Transparency Platform</a></li>' +
      '<li><strong>Strom:</strong> <a href="https://www.smard.de" rel="noopener">Bundesnetzagentur | SMARD.de</a>, Lizenz CC BY 4.0</li>' +
      '<li><strong>Kraftstoffpreise:</strong> <a href="https://www.tankerkoenig.de" rel="noopener">Tankerkönig.de</a>, Lizenz CC BY 4.0</li>' +
      '<li><strong>Wetter:</strong> <a href="https://open-meteo.com" rel="noopener">Open-Meteo.com</a>, Lizenz CC BY 4.0</li>' +
      '<li><strong>Netzfrequenz:</strong> <a href="https://www.energy-charts.info" rel="noopener">Energy-Charts.info</a> (Fraunhofer ISE), Lizenz CC BY 4.0, für Verlauf und Ereignisse; Momentwert: netzfrequenz.info (inoffiziell)</li>' +
      '<li><strong>Strom-Prognosen und Regelzone 50Hertz:</strong> Bundesnetzagentur | SMARD.de (Verbrauch, Wind + Sonne, Residuallast, 50Hertz), CC BY 4.0</li>' +
      '<li><strong>Stromflüsse, installierte Leistung:</strong> Energy-Charts.info, CC BY 4.0</li>' +
      '<li><strong>Frankreich (Kernkraft, Austausch):</strong> RTE éCO2mix über <a href="https://opendata.reseaux-energies.fr" rel="noopener">ODRE</a>, Licence Ouverte 2.0</li>' +
      '<li><strong>Sonnensturm-Vorhersage:</strong> <a href="https://www.swpc.noaa.gov" rel="noopener">NOAA Space Weather Prediction Center</a> (US-Behörde, gemeinfrei)</li>' +
      '<li><strong>Kälte-Wahrscheinlichkeit:</strong> <a href="https://open-meteo.com" rel="noopener">Open-Meteo Ensemble</a> (51 Läufe, 15 Tage), CC BY 4.0</li>' +
      '<li><strong>Reiter Ausfälle:</strong> Elexon (GB-Netzfrequenz), Red Eléctrica (Spanien), Statnett (Norwegen), Cloudflare Radar (Internetverkehr), Deutsche Bahn OpenBoards (Zugausfälle), NASA GIBS (Nachtlicht-Satellitenbilder), Kartenkacheln © <a href="https://www.openstreetmap.org/copyright" rel="noopener">OpenStreetMap-Mitwirkende</a> (ODbL); Lizenzdetails der einzelnen Quellen sind unbestätigt, genaue Liste im Reiter Ausfälle</li>' +
      '<li><strong>Blackout-Anzeigen:</strong> NOAA SWPC (Sonnensturm), Deutscher Wetterdienst (Warnungen), Open-Meteo und SMARD (Dunkelflaute); diese fragt dein Browser direkt ab</li>' +
      '<li><strong>Stromkarte, Lage-Kopf, Strom-Kacheln:</strong> Energy-Charts (Fraunhofer ISE, CC BY 4.0): Grenzflüsse, Stromampel, Erneuerbaren-Prognose, Erzeugung seit 00:00, installierte Leistung; <a href="https://www.marktstammdatenregister.de" rel="noopener">Marktstammdatenregister</a> der Bundesnetzagentur (Großanlagen ab 10 MW, dl-de/by-2-0); Umrisse © GeoBasis-DE / BKG, VG250 (dl-de/by-2-0); Postleitzahl-Mitten GeoNames (CC BY 4.0); Wetterwarnungen Deutscher Wetterdienst über <a href="https://brightsky.dev" rel="noopener">Bright Sky</a> (DWD Open Data); Netzampel <a href="https://stromgedacht.de" rel="noopener">StromGedacht</a> (TransnetBW); Pumpspeicher-Schätzung und Regelzonen-Last: SMARD (CC BY 4.0)</li>' +
      '<li><strong>Rohöl und Erdgaspreis:</strong> Yahoo Finance (verzögert)</li>' +
      '<li><strong>Offizielle Lage und Vorgaben:</strong> <a href="https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/Versorgungssicherheit/aktuelle_gasversorgung/" rel="noopener">Bundesnetzagentur: Aktuelle Lage der Gasversorgung</a></li>' +
      '</ul><p class="meta">Diese App zeigt Rechenbeispiele und Schätzungen auf Basis offener Daten. Verbindlich sind die Bewertungen der Behörden. Alle Angaben ohne Gewähr, keine Handels- oder Versorgungsempfehlung. Die Ampel folgt einer eigenen Annahme (Grün: Prognose am 1. Februar über 30 %, Gelb: 15 bis 30 %, Rot: unter 15 % oder kalter Winter mit leerem Speicher vor dem 1. April), keine amtliche Schwelle.</p>');
  }
  function optionenKachel() {
    var k = kachelHtml('<div class="knopf-zeile" style="margin-top:0"></div><p class="meta">Fernbedienung (Fire TV): Pfeiltasten und OK. Auf anderen Geräten ?tv an die Adresse hängen, um den TV-Modus zu testen. Zurück-Taste schließt Detailseiten.</p>');
    var z = $(".knopf-zeile", k);
    z.appendChild(knopf("Daten jetzt neu laden", function () { aktualisiere(true); }));
    z.appendChild(knopf("Klassische Ansicht", function () { log("bedienung", "Klassische Ansicht"); location.href = "../klassisch.html"; }));
    z.appendChild(knopf("Cache leeren und neu starten", function () {
      log("bedienung", "Cache leeren");
      Promise.all([navigator.serviceWorker ? navigator.serviceWorker.getRegistrations().then(function (r) { var w = location.origin + "/" + location.pathname.split("/")[1] + "/"; return Promise.all(r.filter(function (x) { return x.scope.indexOf(w) === 0; }).map(function (x) { return x.unregister(); })); }) : 0, window.caches ? caches.keys().then(function (ks) { return Promise.all(ks.filter(function (x) { return x.indexOf("energie-") === 0; }).map(function (x) { return caches.delete(x); })); }) : 0]).then(function () { location.reload(); });
    }));
    return k;
  }
  function logKachel() {
    var k = kachelHtml('<div class="knopf-zeile" style="margin-top:0"></div><pre class="log" id="log-ausgabe" tabindex="0"></pre><p class="meta">Zeigt Fehler beim Laden und Bedienschritte mit Uhrzeit und Version. Bleibt auf diesem Gerät, wird nirgends hingeschickt.</p>');
    var z = $(".knopf-zeile", k);
    z.appendChild(knopf("Logbuch kopieren", function () { kopieren(logText()).then(function (ok) { toast(ok ? "Logbuch kopiert" : "Kopieren nicht möglich"); log("bedienung", "Logbuch kopiert"); }); }));
    z.appendChild(knopf("Leeren", function () { eintraege = []; ls(LOGKEY, "[]"); log("info", "Logbuch geleert"); }));
    return k;
  }
  function versionKachel() {
    var k = kachelHtml('<dl class="kv" id="version-kv"></dl><details><summary>Was ist neu?</summary><ul class="plain">' +
      '<li><strong>1.5.2</strong> (16.12.2026): Knopf „Cache leeren“ räumt nur noch den Offline-Speicher dieser App auf; andere Apps auf derselben Adresse bleiben unberührt.</li>' +
      '<li><strong>1.5.1</strong> (14.12.2026): Neue Kachel „Ungeplante Kraftwerksausfälle“ im Reiter Ausfälle (ENTSO-E): Gesamtleistung, Balken je Land, größte ausgefallene Blöcke.</li>' +
      '<li><strong>1.5.0</strong> (13.12.2026): Übernahme der besten Ideen von stromnetz-live.de mit eigenen Daten und eigenem Aussehen: neue Seite „Stromkarte“ (Deutschland mit Bundesländern, Brandenburg hervorgehoben, über 4.300 Großanlagen ab 10 MW aus dem Marktstammdatenregister, animierte Grenzflüsse je Nachbarland, Gleichstrom-Trassen, DWD-Warnstufen, Ebenen-Schalter, Zoom, Steckbrief mit geschätzter Auslastung); Lage-Kopf mit Stromampel, Wetterwarnungen, StromGedacht und günstigstem 3-Stunden-Fenster; Strom-Reiter mit „Heute seit 00:00“ (Verbrauch, Börsenwert, CO₂, Ø Preis), Strommix gruppiert, Erneuerbaren-Prognose, Netzbelastungs-Index (zählt im Blackout-Risiko höchstens gelb), Pumpspeicher-Schätzung, Last je Regelzone; Stundenwechsel-Tracker in der Frequenzseite.</li>' +
      '<li><strong>1.4.0</strong> (13.12.2026): Nach Fable-Prüfung: Strompreis zeigt den aktuellen Preis (nicht den letzten Day-Ahead-Wert) mit Uhrzeit, morgen getrennt; eine gemeinsame Frequenz-Schwellentabelle (gelb 100, rot 200 mHz), Stundenwert mit Uhrzeit und nach 15 min nicht mehr bewertet; Dauerregeln bei Gasmeldungen getrennt; Gas-Einordnung „X von 17 Wintern“ und Kälte-Wahrscheinlichkeit; Datenstand je Quelle (Pille gelb bei Lücken); Blackout-Risiko mit amtlicher Residuallast-Prognose, Sonnensturm-Vorhersage, aktuellen Ausfällen und Frankreich-Kernkraft; Strom für die Regelzone 50Hertz in der Brandenburg-Ansicht; iPhone: nur meta + Lagebild je Minute, Schrift mindestens 11 px, 5 Reiter (Preise unter Mehr), schmale Tabellen; vollständige Quellenliste.</li>' +
      '<li><strong>1.3.0</strong> (13.12.2026): Ausfälle nach Fable-Prüfung: echte Einbrüche werden nicht mehr als Messfehler verworfen, Einstufung braucht Messung + Bestätigung (weniger Fehlalarme), Gründe je Land, eigener Abruf alle 15 min mit Zeitlimit, veralteter Stand rot, Alarm meldet sich bei Änderung erneut, Spanien-Zeit korrigiert, Portugal beim Internetverkehr.</li>' +
      '<li><strong>1.2.4</strong> (13.12.2026): Ausfälle: Warnung, wenn mehrere europäische Datenquellen gleichzeitig nicht antworten (möglicher Großausfall).</li>' +
      '<li><strong>1.2.3</strong> (13.12.2026): Ausfälle: Kraftwerke und Import (Kohle, Gas, Import/Export je Land gegen üblich), Internetverkehr je Land (Cloudflare Radar) mit Einbruch-Erkennung; ungeplante Kraftwerksausfälle (ENTSO-E) vorbereitet, starten mit dem Schlüssel.</li>' +
      '<li><strong>1.2.2</strong> (13.12.2026): Ausfälle: Zugausfälle an 20 Großbahnhöfen (Deutsche Bahn OpenBoards) als Karte und Liste; fallen an mehreren Bahnhöfen gleichzeitig viele Züge aus, steigt die Stufe für Deutschland.</li>' +
      '<li><strong>1.2.1</strong> (13.12.2026): Ausfälle: Cloudflare Radar meldet bestätigte Internetausfälle mit Ursache Strom; laufender Ausfall hebt das Land auf auffällig, landesweiter auf großflächig. Eigene Wechselrichter-Frequenzen live über Home Assistant (alle 10 s).</li>' +
      '<li><strong>1.2.0</strong> (13.12.2026): Neuer Reiter Ausfälle: Karte der Stromausfälle in Europa (britische Netzbetreiber mit Ort, NINA-Warnungen, Lagebild aus 39 Ländern, Copernicus/GDACS, Netzfrequenz).</li>' +
      '<li><strong>1.1.2</strong> (09.12.2026): Netzfrequenz-Seite mit 7 Tagen, Ereignissen und Sekunden-Lupe; eigene Messpunkte aus Home Assistant; Blackout-Risiko mit Vorsorge und Region; Treffsicherheit der Gasprognose mit begrenzter Selbstkorrektur.</li>' +
      '<li><strong>1.0.0</strong> (09.12.2026): Neue Oberfläche, Prognoseband, Ampel.</li></ul></details>'); return k;
  }
  /* Datenstand je Quelle (meta.json: quellen, quellen_fehler) */
  function renderQuellenstand() {
    var el = $("#quellenstand"); if (!el) return;
    var m = D.meta, q = m && m.quellen;
    if (!q) { el.innerHTML = '<p class="meta">Noch keine Angaben je Quelle (kommen mit dem nächsten Datenabruf).</p>'; return; }
    var keys = Object.keys(q).sort(function (a, b) { return (q[a].ok === q[b].ok ? 0 : q[a].ok ? 1 : -1) || a.localeCompare(b); });
    var fehl = (m.quellen_fehler || []).length, bn = D.bnetza_gas, rt = bn && bn.verworfene_randtage;
    el.innerHTML = '<p class="meta" style="margin-top:0">' + (fehl ? "<strong>" + fehl + " von " + keys.length + " Quellen ohne frische Daten.</strong>" : "Alle " + keys.length + " Quellen lieferten im letzten Lauf.") + " Gezeigt wird dann der letzte gute Stand.</p>" +
      '<ul class="plain quellenstand">' + keys.map(function (k) {
        var x = q[k], fd = x.fach_datum ? (/^\d{4}-\d{2}-\d{2}$/.test(x.fach_datum) ? datLang(x.fach_datum) : uhr(x.fach_datum)) : null;
        return '<li class="' + (x.ok ? "ok" : "fehl") + '"><i aria-hidden="true"></i><span><strong>' + esc(quelleName(k)) + "</strong> " + (x.ok ? "ok" : "Fehler" + (x.fehler_seit ? " seit " + uhr(x.fehler_seit) : "")) +
          "<small>" + (fd ? "Daten von " + esc(fd) + " · " : "") + "letzter Abruf " + (x.letzter_versuch ? uhr(x.letzter_versuch) : "–") + (x.ok ? "" : x.letzter_erfolg ? " · letzter Erfolg " + uhr(x.letzter_erfolg) : "") + (!x.ok && x.fehler ? " · " + esc(String(x.fehler).slice(0, 80)) : "") + "</small></span></li>";
      }).join("") + "</ul>" + (rt && rt.length ? '<p class="meta">Gasimporte (Bundesnetzagentur): unvollständig gemeldete letzte Tage wurden nicht verwendet: ' + rt.map(datKurz).join(", ") + ".</p>" : "");
  }
  function renderVersion() {
    var el = $("#version-kv"); if (!el) return;
    var v = D.gas_vorausschau, m = D.meta, sw = navigator.serviceWorker && navigator.serviceWorker.controller;
    var rows = [["App", "v" + VERSION], ["Prognosemodell", v && v.modell_version != null ? "Version " + v.modell_version : "–"], ["Letzter Datenabruf", m && m.letzter_lauf ? uhr(m.letzter_lauf) : "–"], ["Prognosestand", v && v.stand ? uhr(v.stand) : "–"], ["Offline-Hülle", sw ? "aktiv" : "noch nicht aktiv"], ["Datenquelle", DATA_PFAD + "*.json"]];
    el.innerHTML = rows.map(function (r) { return "<dt>" + esc(r[0]) + "</dt><dd>" + esc(r[1]) + "</dd>"; }).join("");
  }

  function pageIds(s) {
    var sc = bb() ? "bb" : "de";
    return $$(".kachel[id]", $("#s-" + s)).filter(function (a) { var d = a.getAttribute("data-scope"); return !d || d === sc; }).map(function (a) { return a.id; });
  }
  function ladeSeite(s) {
    if (s !== "lage" && s !== "ausfall") sicher(["meta"]).then(renderStandPille);   // Stand-Pille auch beim Direkteinstieg auf anderen Reitern
    if (s === "karte") return sicher(["meta"]).then(function () { renderStandPille(); return window.Karte.laden(); });
    if (s === "ausfall") return sicher(["meta"]).then(function () { renderStandPille(); return window.Ausfall.laden(); });
    if (s === "lage") window.Risiko.laden();
    if (s === "lage") return sicher(["meta", "gas_speicher", "gas_vorausschau", "gas_umfeld_vorausschau", "reichweite", "strom", "strom_plus", "frequenz", "kraftstoff", "wetter", "gas_stoerungen"]).then(function () { renderLage(); renderStandPille(); });
    if (s === "strom") sicher(["strom_plus"]).then(function () { window.StromPlus.render(); });
    var ids = pageIds(s).filter(function (i) { return KAT[i]; });
    return (s === "mehr" ? sicher(["meta", "bnetza_gas"]) : Promise.resolve()).then(function () { return sorge(ids); }).then(function () { if (s === "mehr") { renderVersion(); renderQuellenstand(); zeigeLog(); } });
  }

  /* ============================== Navigation ============================== */
  var zeiger = $("#zeiger"), tabs = $$("#leiste button");
  function zeigerSetzen(i) { zeiger.style.transform = "translateX(" + i * 100 + "%)"; }
  function zeige(s, ohneLog, instant) {
    if (SEITEN.indexOf(s) < 0) s = "lage";
    if (s === aktuell) { window.scrollTo(0, 0); return; }
    if (!seitenGebaut[s]) { SEITENBAU[s]($("#s-" + s)); seitenGebaut[s] = 1; }
    var von = aktuell, ri = SEITEN.indexOf(s) > SEITEN.indexOf(von || "lage") ? "vor" : "zurueck";
    function wechsel() {
      SEITEN.forEach(function (n) { $("#s-" + n).hidden = n !== s; });
      tabs.forEach(function (b) { if (b.getAttribute("data-s") === tabVon(s)) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
      zeigerSetzen(TABS.indexOf(tabVon(s))); window.scrollTo(0, 0);
      var sec = $("#s-" + s); sec.classList.add("neu"); $$(".st", sec).forEach(function (e, i) { if (!e.style.getPropertyValue("--i")) e.style.setProperty("--i", Math.min(i, 12)); });
      setTimeout(function () { sec.classList.remove("neu"); }, 1400);
    }
    aktuell = s;
    try { history.replaceState(history.state, "", "#" + s); } catch (e) { }
    document.title = "Energie Brandenburg v" + VERSION + " · " + TITEL[s];
    if (!ohneLog) log("bedienung", "Reiter " + TITEL[s]);
    if (document.startViewTransition && !reduce && von && !instant) { document.documentElement.setAttribute("data-richtung", ri); document.startViewTransition(wechsel); } else wechsel();
    ladeSeite(s);
  }
  tabs.forEach(function (b) { b.addEventListener("click", function () { zeige(b.getAttribute("data-s")); }); });

  /* ---------- Ansicht Deutschland / Brandenburg ---------- */
  function setzeScope(sc, ohneLog) {
    sc = sc === "bb" ? "bb" : "de";
    document.body.classList.toggle("scope-bb", sc === "bb"); document.body.classList.toggle("scope-de", sc === "de");
    $$(".ebene button").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-ansicht") === sc ? "true" : "false"); });
    ls("energie.ansicht", sc); L.setScope(sc);
    if (!ohneLog) log("bedienung", "Ansicht " + (sc === "bb" ? "Brandenburg" : "Deutschland"));
    heroAnim = true; renderLage(); heroAnim = false;
    if (aktuell && aktuell !== "lage") ladeSeite(aktuell);
  }
  $$(".ebene button").forEach(function (b) { b.addEventListener("click", function () { if (b.getAttribute("aria-pressed") !== "true") setzeScope(b.getAttribute("data-ansicht")); }); });

  /* ---------- Delegierte Klicks: Szenario, Sheets, Sprünge ---------- */
  document.addEventListener("click", function (e) {
    var t = e.target.closest && e.target.closest("[data-k],[data-oeffne],[data-zeile],[data-sicht],[data-s]"); if (!t || t.closest("#leiste")) return;
    if (t.hasAttribute("data-sicht")) { oeffneSicht(t.getAttribute("data-sicht"), t); return; }
    if (t.hasAttribute("data-k") && t.closest("#hero")) {
      sel = t.getAttribute("data-k"); L.state.sel = sel; ls("energie.szenario", sel); log("bedienung", "Szenario " + NAMEN[sel]);
      heroAnim = false; var al = $("#hero"); renderHero(); $("#hero").classList.remove("statisch"); renderMini(); return;
    }
    if (t.hasAttribute("data-zeile")) { var z = ZEILEN[t.getAttribute("data-zeile")]; oeffneSheet(z[0], z[1], t); return; }
    if (t.hasAttribute("data-oeffne")) { var id = t.getAttribute("data-oeffne"); oeffneSheet([id], KAT[id][0], t); return; }
    if (t.hasAttribute("data-s") && t.tagName === "BUTTON") zeige(t.getAttribute("data-s"));
  });

  /* ============================== Sheet ============================== */
  var sheet = $("#sheet"), sheetInhalt = $("#sheet-inhalt"), sheetOffen = null, sheetAuf = null, sheetHistorie = false, sicht = null;
  function inertSetzen(an) { ["main", ".kopf", "#leiste"].forEach(function (s) { var e = $(s); if (e) { if (an) e.setAttribute("inert", ""); else e.removeAttribute("inert"); } }); if (an) sheet.removeAttribute("inert"); else sheet.setAttribute("inert", ""); }
  function oeffneSheet(ids, titel, ausloeser) {
    if (sheetOffen) return;
    ids = ids.filter(function (i) { var d = $("#" + i).getAttribute("data-scope"); return !d || d === (bb() ? "bb" : "de"); });
    if (!ids.length) { toast("Dazu gibt es für diese Ansicht keine Daten."); return; }
    sheetOffen = ids; sheetAuf = ausloeser || null;
    $("#sheet-titel").textContent = titel; sheetInhalt.innerHTML = '<p class="sheet-laden">Lädt …</p>';
    log("bedienung", "Details: " + titel);
    sorge(ids).then(function () {
      if (!sheetOffen) return;
      sheetInhalt.innerHTML = "";
      ids.forEach(function (i) { var a = document.getElementById(i); a.classList.toggle("mehrfach", ids.length > 1); sheetInhalt.appendChild(a); });
      sheetInhalt.scrollTop = 0;
    });
    zeigeSheet();
  }
  function zeigeSheet() {
    inertSetzen(true); sheet.classList.add("offen");
    try { history.pushState({ sheet: 1 }, "", location.hash || "#" + (aktuell || "lage")); sheetHistorie = true; } catch (e) { sheetHistorie = false; }
    setTimeout(function () { $("#sheet-zu").focus({ preventScroll: true }); }, 60);
  }
  /* Eigene Detailseiten (window.Sichten). Ist schon ein Blatt offen, wird nur der Inhalt getauscht. */
  function oeffneSicht(name, ausloeser) {
    var v = window.Sichten[name]; if (!v) return;
    var warOffen = !!sheetOffen;
    if (warOffen) { if (sicht) sicht.zu(); sheetOffen.forEach(function (i) { vorrat.appendChild(document.getElementById(i)); }); }
    else sheetAuf = ausloeser || null;
    sheetOffen = []; sicht = v;
    $("#sheet-titel").textContent = v.titel; sheetInhalt.innerHTML = ""; sheetInhalt.scrollTop = 0;
    log("bedienung", "Seite: " + v.titel);
    if (!warOffen) zeigeSheet(); else $("#sheet-zu").focus({ preventScroll: true });
    try { v.auf(sheetInhalt); } catch (e) { log("fehler", v.titel + ": " + e.message); }
  }
  function schliesseSheet(ausHistorie) {
    if (!sheetOffen) return;
    var ids = sheetOffen; sheetOffen = null;
    if (sicht) { sicht.zu(); sicht = null; }
    sheet.classList.remove("offen"); inertSetzen(false);
    setTimeout(function () { if (sheetOffen) return; ids.forEach(function (i) { var a = document.getElementById(i); a.classList.remove("mehrfach"); vorrat.appendChild(a); }); sheetInhalt.innerHTML = ""; }, 480);
    if (sheetHistorie && !ausHistorie) { sheetHistorie = false; try { history.back(); } catch (e) { } } else sheetHistorie = false;
    if (ids.indexOf("cUeberblick") >= 0) { sel = L.state.sel || sel; ls("energie.szenario", sel); var h = heroAnim; heroAnim = false; renderLage(); heroAnim = h; }
    if (sheetAuf && document.body.contains(sheetAuf)) sheetAuf.focus({ preventScroll: true });
  }
  $("#sheet-zu").addEventListener("click", function () { schliesseSheet(false); });
  window.addEventListener("popstate", function () { if (sheetOffen) { sheetHistorie = false; schliesseSheet(true); } });
  document.addEventListener("keydown", function (e) { if (sheetOffen && (e.key === "Escape" || e.key === "GoBack" || e.key === "BrowserBack" || e.keyCode === 27 || e.keyCode === 4)) { e.preventDefault(); schliesseSheet(false); } });

  /* ============================== Stand, Aktualisierung ============================== */
  function renderStandPille() {
    var p = $("#stand-pille"), m = D.meta, t = p.querySelector("span");
    var viele = Object.keys(ladefehler).length;
    if (!m && viele) { p.className = "stand-pille fehler"; t.textContent = "Keine Daten"; return; }
    if (!m || !m.letzter_lauf) { p.className = "stand-pille warte"; t.textContent = "lädt …"; return; }
    var alter = (Date.now() - Date.parse(m.letzter_lauf)) / 36e5;
    if (Object.keys(offlineDat).length) { p.className = "stand-pille alt"; t.textContent = "Offline-Stand " + uhr(m.letzter_lauf); }
    else if (alter > 6) { p.className = "stand-pille alt"; t.textContent = "Veraltet " + uhr(m.letzter_lauf); }
    else if (m.quellen_fehler && m.quellen_fehler.length) { p.className = "stand-pille alt"; t.textContent = "Stand " + uhr(m.letzter_lauf) + " · " + m.quellen_fehler.length + (m.quellen_fehler.length === 1 ? " Lücke" : " Lücken"); p.title = "Ohne frische Daten: " + m.quellen_fehler.map(quelleName).join(", "); }
    else { p.className = "stand-pille ok"; t.textContent = "Stand " + uhr(m.letzter_lauf); p.removeAttribute("title"); }
  }
  var laeuft = false, letzteAkt = Date.now();
  /* Minutenabruf: nur meta.json (und das Lagebild stromausfall.json, falls schon geladen). Alle übrigen Dateien werden nur neu geholt,
   * wenn sich meta.letzter_lauf geändert hat (oder bei „Daten jetzt neu laden“). Spart Datenvolumen am iPhone. */
  function aktualisiere(manuell) {
    if (laeuft) return Promise.resolve(); laeuft = true; letzteAkt = Date.now();
    var p = $("#stand-pille"); if (manuell) { p.className = "stand-pille warte"; p.querySelector("span").textContent = "lädt …"; log("bedienung", "Daten neu laden"); }
    var vorher = D.meta && D.meta.letzter_lauf;
    return holen("meta").then(function (metaNeu) {
      var lauf = D.meta && D.meta.letzter_lauf, neuerLauf = !!manuell || !!ladefehler.meta || lauf !== vorher;
      window.EnergieApp.neuerLauf = neuerLauf;
      var rest = neuerLauf ? Object.keys(geladen).filter(function (n) { return n !== "meta"; }) : (geladen.stromausfall ? ["stromausfall"] : []);
      return Promise.all(rest.map(holen)).then(function (res) {
        var geaendert = metaNeu || res.some(Boolean);
        if (neuerLauf && (geaendert || manuell)) { heroAnim = false; renderLage(); Object.keys(gerendert).forEach(rendern); renderVersion(); renderQuellenstand(); }
        if (!neuerLauf && res.some(Boolean)) window.Risiko.kachel();
        renderStandPille(); renderHinweise();
        if (aktuell === "ausfall") window.Ausfall.render();
        if (aktuell === "karte") window.Karte.render();
        if (window.StromPlus) window.StromPlus.render();
        if (sicht && sicht.tick) sicht.tick(); else if (aktuell === "lage" && neuerLauf) window.Risiko.laden(manuell);
        if (manuell) toast(geaendert ? "Daten aktualisiert" : "Daten sind aktuell");
      });
    }).catch(function (e) { log("fehler", "Aktualisieren: " + e.message); }).then(function () { laeuft = false; });
  }
  $("#stand-pille").addEventListener("click", function () { aktualisiere(true); });
  setInterval(function () { if (!document.hidden) aktualisiere(false); }, 60000);
  document.addEventListener("visibilitychange", function () { if (!document.hidden && Date.now() - letzteAkt > 60000) aktualisiere(false); });

  /* ============================== Service Worker ============================== */
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    var hatteSW = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js").then(function (r) { log("info", "Service Worker bereit (v" + VERSION + ")"); }, function (e) { log("fehler", "Service Worker: " + e.message); });
    navigator.serviceWorker.addEventListener("controllerchange", function () { if (hatteSW) { $("#neu-version").hidden = false; log("info", "Neue Version geladen"); } hatteSW = true; });
    $("#neu-laden").addEventListener("click", function () { location.reload(); });
  }

  /* ============================== Start ============================== */
  $("#version").textContent = "v" + VERSION;
  var sc0 = ls("energie.ansicht") === "bb" ? "bb" : "de";
  log("info", "Start v" + VERSION + " (" + (reduce ? "reduzierte Bewegung" : "Animationen an") + ")");
  var start = (location.hash || "").replace("#", "");
  document.body.classList.toggle("scope-bb", sc0 === "bb"); document.body.classList.toggle("scope-de", sc0 === "de");
  $$(".ebene button").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-ansicht") === sc0 ? "true" : "false"); });
  L.setScope(sc0);
  window.EnergieApp = { neuerLauf: false, version: VERSION, daten: D, log: log, toast: toast, reduce: reduce, DATA_PFAD: DATA_PFAD, sicher: sicher };
  var HEIMAT = { frequenz: "strom", messpunkte: "strom", risiko: "lage", vorsorge: "mehr", region: "mehr", treffsicherheit: "gas" };
  var vonAnmeldung = window.HAVerbindung.start();
  if (vonAnmeldung) start = "messpunkte";
  zeige(SEITEN.indexOf(start) >= 0 ? start : HEIMAT[start] || "lage", true, true);
  if (HEIMAT[start]) oeffneSicht(start);
  window.HAVerbindung.beiAenderung(function (was) { if (was === "verbunden") window.Risiko.kachel(); });
  window.addEventListener("hashchange", function () { var h = location.hash.replace("#", ""); if (HEIMAT[h]) { zeige(HEIMAT[h]); oeffneSicht(h); return; } if (SEITEN.indexOf(h) >= 0 && h !== aktuell && !sheetOffen) zeige(h); });
  setTimeout(function () { heroAnim = false; }, 2500);
})();
