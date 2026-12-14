/* Energie Brandenburg · Blackout-Risiko: Indikatoren mit offener Ampel (nach dem Blackout-Kieker), Vorsorge, Region.
 * Bewusst KEINE Prozent-Wahrscheinlichkeit: die lässt sich nicht seriös beziffern. */
(function () {
  "use strict";
  var F = window.Fmt, $ = F.$, $$ = F.$$, esc = F.esc, zahl = F.zahl, zeit = F.zeit, alter = F.alter;
  function A() { return window.EnergieApp; }
  var MIN = 60e3, STD = 3600e3, RANG = { grau: 0, info: 0, gruen: 1, gelb: 2, rot: 3 };
  var MAX_ALTER = { freq: 90 * MIN, preis: 2 * STD, dwd: STD, kp: 6 * STD, gas: window.Schwellen.gasGueltig, dunkel: 36 * STD, fluesse: 3 * STD };
  var istAlt = function (t, max) { return t == null || !isFinite(t) || Date.now() - t > max; };
  var stufeMhz = function (m) { return window.Schwellen.freqStufe(m); };   // gemeinsame Tabelle: gelb ab 100, rot ab 200 mHz
  var hoeher = function (a, b) { return RANG[b] > RANG[a] ? b : a; };
  var deckeln = function (s, d) { return d && RANG[s] > RANG[d] ? d : s; };

  /* ---------- Auswertung (reine Logik) ---------- */
  /* Stufe erst, wenn zwei Minutenmittel in Folge sie erreichen; 1-s-Spitzen werden nur genannt. */
  function freqAuswertung(minuten, letzter) {
    var t = letzter.unix * 1000;
    var l = minuten.filter(function (x) { return x[0] * 1000 >= t - 15 * MIN && x[0] * 1000 <= t; });
    var abw = l.map(function (x) { return Math.abs(x[1] - 50) * 1000; });
    var spitze = l.length ? Math.max.apply(null, l.map(function (x) { return Math.max(Math.abs(x[2] - 50), Math.abs(x[3] - 50)) * 1000; })) : Math.abs(letzter.hz - 50) * 1000;
    var stufe = "gruen";
    for (var i = 1; i < abw.length; i++) stufe = hoeher(stufe, stufeMhz(Math.min(abw[i], abw[i - 1])));
    if (abw.length < 2) stufe = deckeln(stufeMhz(abw.length ? abw[0] : Math.abs(letzter.hz - 50) * 1000), "gelb");
    return { t: t, hz: letzter.hz, stufe: stufe, maxMittel: abw.length ? Math.max.apply(null, abw) : null, spitze: spitze };
  }
  /* Gesamtstufe = höchste aktuelle Anzeige. Fehlt etwas: "unvollständig"; fehlt mehr als die Hälfte: keine Stufe. */
  function gesamtAmpel(ind) {
    var z = ind.filter(function (x) { return !x.nurInfo; }), akt = z.filter(function (x) { return x.stufe !== "grau"; });
    var h = akt.reduce(function (m, x) { return hoeher(m, deckeln(x.stufe, x.deckel)); }, "gruen");
    return { stufe: !akt.length || akt.length < z.length / 2 ? "grau" : h, k: akt.length, n: z.length, unvollstaendig: akt.length < z.length };
  }
  function windCF(v) { return v == null ? null : v < 3 || v >= 25 ? 0 : v >= 12 ? 1 : (v * v * v - 27) / (1728 - 27); }
  var mittel = function (a) { var w = a.filter(function (x) { return x != null && isFinite(x); }); return w.length ? w.reduce(function (s, x) { return s + x; }, 0) / w.length : null; };
  function wochenMatrix(serie) {
    var s = [], n = [], i, j;
    for (i = 0; i < 7; i++) { s.push([]); n.push([]); for (j = 0; j < 24; j++) { s[i].push(0); n[i].push(0); } }
    serie.forEach(function (p) { var d = new Date(p[0]), t = (d.getDay() + 6) % 7; s[t][d.getHours()] += p[1]; n[t][d.getHours()]++; });
    return s.map(function (z, d) { return z.map(function (v, h) { return n[d][h] ? v / n[d][h] : null; }); });
  }
  /* Dunkelflaute: Anteil (Wind + Sonne, aus der Wettervorhersage geschätzt) an der Last, nächste 3 Tage. */
  function dunkelflaute(orte, inst, profil, ist) {
    var stunden = orte[0].hourly.time.map(function (z, i) {
      var t = z * 1000, d = new Date(t);
      var wind = mittel(orte.map(function (o) { return windCF(o.hourly.wind_speed_100m[i]); }));
      var sonne = mittel(orte.map(function (o) { return o.hourly.shortwave_radiation[i]; }));
      var nord = windCF(orte[0].hourly.wind_speed_100m[i]);
      return { t: t, temp: mittel(orte.map(function (o) { return o.hourly.temperature_2m[i]; })), windMw: wind == null ? null : (wind * inst.won + (nord == null ? wind : nord) * inst.woff) * 1000, solarMw: (sonne || 0) * 0.8 * inst.pv, last: profil[(d.getDay() + 6) % 7][d.getHours()] };
    });
    var naechste = function (t) { return stunden.reduce(function (b, x) { return Math.abs(x.t - t) < Math.abs(b.t - t) ? x : b; }); };
    var fw = 1, fl = 1;
    if (ist) {
      var s = naechste(ist.t);
      if (s.windMw > 500 && Math.abs(s.t - ist.t) < 3 * STD) fw = Math.max(0.4, Math.min(2.5, ist.wind / s.windMw));
      var d = new Date(ist.t), p = profil[(d.getDay() + 6) % 7][d.getHours()];
      if (p > 1000 && ist.last) fl = Math.max(0.8, Math.min(1.5, ist.last / p));
    }
    var lauf = 0;
    stunden.forEach(function (x) { x.anteil = x.windMw == null || !x.last ? null : (x.windMw * fw + x.solarMw) / (x.last * fl) * 100; lauf = x.anteil != null && x.anteil < 20 ? lauf + 1 : 0; x.lauf = lauf; });
    var bis = Date.now() + 72 * STD, max = 0, maxEnde = 0, temps = [];
    stunden.forEach(function (x, i) { if (x.t < Date.now() - STD) return; if (x.t <= bis) { temps.push(x.temp); } if (x.lauf > max && x.t - (x.lauf - 1) * STD <= bis) { max = x.lauf; maxEnde = x.t; } });
    var temp = mittel(temps), jetztAnteil = naechste(Date.now()).anteil;
    return { stufe: max >= 48 && temp != null && temp < 0 ? "rot" : max >= 24 ? "gelb" : "gruen", max: max, maxEnde: maxEnde, temp: temp, anteil: jetztAnteil, start: stunden[0].t };
  }

  /* Kennzahlen aus strom_prognose.json für die nächsten 72 h (ab 1 h zurück); null, wenn Datei fehlt oder abgelaufen */
  function prognoseWerte(sp) {
    if (!sp || !sp.verlauf || !sp.verlauf.length) return null;
    var jetzt = Date.now(), von = jetzt - STD, bis = jetzt + 72 * STD, anteil = null, anteilT = null, res = null, resT = null, n = 0, t0 = null;
    sp.verlauf.forEach(function (x) {
      var t = x.ts * 1000; if (t < von || t > bis) return;
      var r = x.residual_prognose_mw != null ? x.residual_prognose_mw : x.residual_ist_mw;
      if (x.verbrauch_mw && x.wind_pv_mw != null) { var a = x.wind_pv_mw / x.verbrauch_mw * 100; if (anteil == null || a < anteil) { anteil = a; anteilT = t; } }
      if (r != null && (res == null || r > res)) { res = r; resT = t; }
      n++; if (t0 == null) t0 = t;
    });
    if (!n || anteil == null || res == null) return null;
    if (sp.bis * 1000 < jetzt - 6 * STD) return null;            // Prognose abgelaufen
    return { anteil: anteil, anteilT: anteilT, res: res, resT: resT, t0: t0 };
  }

  /* ---------- Externe Quellen (direkt aus dem Browser) ---------- */
  var ext = {}, extZeit = 0, extLaeuft = null;
  function holen(url, text) {
    var c = new AbortController(), z = setTimeout(function () { c.abort(); }, 20000);
    return fetch(url, { signal: c.signal }).then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return text ? r.text() : r.json(); }).finally(function () { clearTimeout(z); });
  }
  var ORTE = [[54.48, 9.05], [51.76, 14.33], [48.37, 10.9], [51.96, 7.63], [51.31, 9.48], [52.754, 13.237]];
  var QUELLEN = {
    orte: function () {
      return holen("https://api.open-meteo.com/v1/forecast?latitude=" + ORTE.map(function (o) { return o[0]; }).join(",") + "&longitude=" + ORTE.map(function (o) { return o[1]; }).join(",") + "&hourly=wind_speed_100m,shortwave_radiation,temperature_2m&forecast_days=5&timezone=GMT&timeformat=unixtime&wind_speed_unit=ms").then(function (d) { if (!d[0] || !d[0].hourly) throw new Error("unerwartetes Format"); return d; });
    },
    last: function () {
      try { var c = JSON.parse(localStorage.getItem("energie.smardlast") || "null"); if (c && Date.now() - c.t < 6 * STD) return Promise.resolve(c.d); } catch (e) { }
      var B = "https://www.smard.de/app/chart_data/410/DE/";
      return holen(B + "index_hour.json").then(function (idx) {
        return Promise.all(idx.timestamps.slice(-8).map(function (t) { return holen(B + "410_DE_hour_" + t + ".json").then(function (d) { return d.series || []; }).catch(function () { return []; }); }));
      }).then(function (teile) {
        var s = [].concat.apply([], teile).filter(function (p) { return p[1] != null; });
        if (!s.length) throw new Error("keine Lastwerte");
        try { localStorage.setItem("energie.smardlast", JSON.stringify({ t: Date.now(), d: s })); } catch (e) { }
        return s;
      });
    },
    kp: function () {
      return holen("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json").then(function (d) {
        var r = (Array.isArray(d[0]) ? d.slice(1).map(function (z) { return [z[0], z[1]]; }) : d.map(function (z) { return [z.time_tag, z.Kp != null ? z.Kp : z.kp_index]; }))
          .map(function (z) { return { t: Date.parse(String(z[0]).replace(" ", "T").replace(/Z?$/, "Z")), kp: parseFloat(z[1]) }; }).filter(function (x) { return isFinite(x.kp) && isFinite(x.t); });
        if (!r.length) throw new Error("keine Kp-Werte");
        return r[r.length - 1];
      });
    },
    dwd: function () {
      return holen("https://www.dwd.de/DWD/warnungen/warnapp/json/warnings.json", true).then(function (txt) {
        var d = JSON.parse(txt.replace(/^\s*warnWetter\.loadWarnings\(/, "").replace(/\);?\s*$/, "")), alle = [];
        Object.keys(d.warnings || {}).forEach(function (z) {
          d.warnings[z].forEach(function (w) {
            var stufe = Math.max(0, (w.level == null ? 1 : w.level) - 1), h = String(w.headline || "").toUpperCase();
            var aus = /EXTREME\S* UNWETTERWARNUNG/.test(h) ? 4 : /UNWETTERWARNUNG/.test(h) ? 3 : 0;
            alle.push({ stufe: Math.max(stufe, aus), start: w.start, end: w.end, region: w.regionName || "", land: w.state || "", ereignis: w.event || "" });
          });
        });
        return { zeit: d.time, alle: alle };
      });
    }
  };
  function ladeExtern(erzwingen) {
    if (extLaeuft) return extLaeuft;
    if (!erzwingen && Date.now() - extZeit < 10 * MIN) return Promise.resolve();
    extZeit = Date.now();
    extLaeuft = Promise.all(Object.keys(QUELLEN).map(function (k) {
      return QUELLEN[k]().then(function (d) { ext[k] = { ok: true, d: d }; }).catch(function (e) {
        var grund = e.name === "AbortError" ? "keine Antwort" : e.message;
        if (!ext[k] || ext[k].ok) A().log("fehler", "Risiko-Quelle " + k + ": " + grund);
        if (!ext[k] || !ext[k].ok) ext[k] = { ok: false, grund: grund };
      }).then(neuZeichnen);
    })).then(function () { extLaeuft = null; });
    return extLaeuft;
  }
  var grundVon = function (k) { return !ext[k] ? "lädt …" : ext[k].ok ? "" : ext[k].grund; };

  /* ---------- Indikatoren ---------- */
  var ebene = "bb";
  try { ebene = localStorage.getItem("energie.risiko.ebene") || "bb"; } catch (e) { }
  var EB = function () { return window.RegionDaten.EBENEN; };
  if (!EB()[ebene]) ebene = "bb";
  function indikatoren() {
    var D = A().daten, L = [], N = window.Netz;
    function ind(key, name, stufe, text, t, quelle, regel, extra) { var o = { key: key, name: name, stufe: stufe, text: text, t: t, quelle: quelle, regel: regel }; for (var k in extra || {}) o[k] = extra[k]; L.push(o); }
    // Frequenz
    var rF = "Gelb ab " + window.Schwellen.freq.gelb + " mHz, Rot ab " + window.Schwellen.freq.rot + " mHz Abweichung (gleiche Tabelle wie überall in der App), jeweils erst nach 2 Minuten in Folge. Älter als 90 min zählt nicht; ein einzelner Abrufwert zählt nur bis 15 min.";
    var g = N.grenzen(), r = null, qF = "Energy-Charts (Fraunhofer ISE), CC BY 4.0";
    if (g) r = freqAuswertung(N.minuten(g.bis - 16 * MIN, g.bis).map(function (p) { return [p.t / 1000, p.m, p.lo, p.hi]; }), { unix: g.bis / 1000, hz: g.hz });
    var H = window.HAVerbindung, zr = H.ref.mittel && H.zustand[H.ref.mittel];
    if ((!r || istAlt(r.t, MAX_ALTER.freq)) && zr && isFinite(parseFloat(zr.state)) && !istAlt(zr.lu, 10 * MIN)) { r = freqAuswertung([], { unix: zr.lu / 1000, hz: parseFloat(zr.state) }); qF = "Referenzsensor in deinem Home Assistant (Einzelwert)"; }
    if (!r) ind("freq", "Netzfrequenz", "grau", "Keine Frequenzdaten" + (N.fehler ? " (" + N.fehler + ")" : "") + ".", null, qF, rF);
    else if (istAlt(r.t, MAX_ALTER.freq)) ind("freq", "Netzfrequenz", "grau", "Veraltet, zählt nicht.", r.t, qF, rF);
    else ind("freq", "Netzfrequenz", r.stufe, r.maxMittel != null ? "Größte Abweichung im 1-min-Mittel der letzten 15 min: " + zahl(r.maxMittel, 0) + " mHz. Größte 1-s-Spitze: " + zahl(r.spitze, 0) + " mHz." : "Einzelwert " + zahl(r.hz, 3) + " Hz.", r.t, qF, rF, { wert: zahl(r.hz, 3) + " Hz" });
    // Preis
    var s = D.strom, rP = "Gelb ab 300, Rot über 600 €/MWh (eigene Schwelle). Hoher Preis zeigt Knappheit, nicht Ausfall.";
    var pj = s && s.preis_aktuell && s.preis_aktuell.zeit_ms && s.preis_aktuell.eur_mwh != null ? [s.preis_aktuell.zeit_ms / 1000, s.preis_aktuell.eur_mwh] : s && (s.preis_verlauf || []).filter(function (p) { return p[0] * 1000 <= Date.now(); }).pop();
    if (!pj || istAlt(pj[0] * 1000, MAX_ALTER.preis)) ind("preis", "Börsenstrompreis", "grau", pj ? "Letzter Preispunkt ist zu alt, zählt nicht." : "Keine Preisdaten.", pj ? pj[0] * 1000 : null, "SMARD (CC BY 4.0)", rP);
    else ind("preis", "Börsenstrompreis", pj[1] > 600 ? "rot" : pj[1] >= 300 ? "gelb" : "gruen", zahl(pj[1], 0) + " €/MWh in der Stunde ab " + F.uhr(pj[0] * 1000) + ".", pj[0] * 1000, "SMARD (CC BY 4.0)", rP, { wert: zahl(pj[1], 0) + " €/MWh" });
    // Netzbelastungs-Index (eigene Näherung aus Last, Wind, Frequenz, Grenzfluss; data/strom_plus.json)
    var rB = "Eigene Näherung 0–100 aus Last (30 %), Windeinspeisung als Nord-Süd-Transport (30 %), Frequenzabweichung (20 %) und Grenzfluss (20 %). Gelb ab 80, Rot ab 92; zählt für die Gesamtstufe höchstens als Gelb, weil es kein amtlicher Wert ist.", sb = D.strom_plus, bl = sb && sb.belastung;
    if (!bl || bl.index == null) ind("netzlast", "Netzbelastung", "grau", "Kein Index vorhanden.", null, "Energy-Charts (CC BY 4.0), eigene Rechnung", rB, { deckel: "gelb" });
    else if (istAlt(Date.parse(sb.stand), 4 * STD)) ind("netzlast", "Netzbelastung", "grau", "Index veraltet, zählt nicht.", Date.parse(sb.stand), "Energy-Charts (CC BY 4.0), eigene Rechnung", rB, { deckel: "gelb" });
    else ind("netzlast", "Netzbelastung", bl.index >= 92 ? "rot" : bl.index >= 80 ? "gelb" : "gruen", "Index " + bl.index + " von 100 (" + bl.stufe + "): Last " + bl.teile.last + ", Wind " + bl.teile.wind + ", Frequenz " + bl.teile.frequenz + ", Grenzfluss " + bl.teile.grenzfluss + " (je 0–100).", Date.parse(sb.stand), "Energy-Charts (CC BY 4.0), eigene Rechnung", rB, { wert: bl.index + " / 100", deckel: "gelb" });
    // Dunkelflaute: bevorzugt amtliche SMARD-Prognose (Verbrauch, Wind + PV, Residuallast), Rückfall: grobe eigene Schätzung
    var SWR = window.Schwellen.residual, sp = D.strom_prognose, pv = prognoseWerte(sp);
    var rD = "Gelb: Residuallast-Spitze (Last minus Wind und Sonne) in den nächsten 3 Tagen über " + zahl(SWR.gelbMw / 1000, 0) + " GW oder Wind + Sonne unter " + SWR.gelbAnteil + " % der Last. Rot: beides zugleich. Begründung: Eine Winterspitzenlast von rund 75 GW mit sehr wenig Wind und Sonne ergibt gut 60 GW Residuallast; das ist nur bei kalten Flautenabenden zu erwarten und der Bereich, in dem steuerbare Kraftwerke, Speicher und Importe nahe an ihre übliche Auslastung kommen. Eigene Schwelle, nicht amtlich. Ohne Prognosedatei: grobe Schätzung aus Wettervorhersage (gelb ab 24 h unter 20 % der Last).";
    var qD = "SMARD Prognosen (CC BY 4.0)";
    if (pv) {
      var stu = pv.res > SWR.gelbMw && pv.anteil < SWR.gelbAnteil ? "rot" : pv.res > SWR.gelbMw || pv.anteil < SWR.gelbAnteil ? "gelb" : "gruen";
      ind("dunkel", "Dunkelflaute", stu, "Nächste 3 Tage (amtliche Prognose): Wind + Sonne mindestens " + zahl(pv.anteil, 0) + " % der Last (" + F.uhr(pv.anteilT) + "), Residuallast-Spitze " + zahl(pv.res / 1000, 1) + " GW (" + F.uhr(pv.resT) + ").", sp.stand ? Date.parse(sp.stand) : pv.t0, qD, rD, { wert: zahl(pv.res / 1000, 0) + " GW Residuallast" });
    } else {
      qD = "Open-Meteo, SMARD, Energy-Charts (Rückfall: eigene Schätzung)";
      var U = D.netz_umfeld, inst = U && U.installiert && U.installiert.gw;
      if (!ext.orte || !ext.orte.ok || !ext.last || !ext.last.ok) ind("dunkel", "Dunkelflaute", "grau", "Prognose und Wettervorhersage fehlen: " + (grundVon("orte") || grundVon("last")) + ".", null, qD, rD);
      else if (!inst) ind("dunkel", "Dunkelflaute", "grau", "Installierte Leistung fehlt.", null, qD, rD);
      else {
        var ist = null;
        if (s && s.erzeugung_mw && !istAlt(s.daten_stand_ms, 6 * STD)) ist = { t: s.daten_stand_ms, wind: (s.erzeugung_mw["Wind onshore"] || 0) + (s.erzeugung_mw["Wind offshore"] || 0), last: s.verbrauch_mw };
        var df = dunkelflaute(ext.orte.d, { won: inst["Wind onshore"], woff: inst["Wind offshore"], pv: inst["Solar AC"] || inst["Solar DC"] }, wochenMatrix(ext.last.d), ist);
        if (istAlt(df.start, MAX_ALTER.dunkel)) ind("dunkel", "Dunkelflaute", "grau", "Wettervorhersage ist veraltet.", df.start, qD, rD);
        else ind("dunkel", "Dunkelflaute", df.stufe, "Rückfall, grobe Schätzung: nächste 3 Tage längste Strecke mit Wind + Sonne unter 20 % der Last etwa " + df.max + " h (Mitteltemperatur " + zahl(df.temp, 0) + " °C). Jetzt etwa " + zahl(df.anteil, 0) + " %.", extZeit, qD, rD, { wert: df.stufe === "gruen" ? "keine lange" : df.max + " h" });
      }
    }
    // Gas
    var rG = "Gelb: bei gleichbleibender Ausspeicherung vor dem 1.2. unter 30 %. Rot: Reichweite unter 30 Tage. Zählt für die Gesamtstufe höchstens als Gelb (Gasmangel führt nicht automatisch zum Stromausfall).";
    var rw = D.reichweite && D.reichweite.deutschland, sp = D.gas_speicher && D.gas_speicher.deutschland;
    var gt = sp && sp.gastag ? Date.parse(sp.gastag) : null;
    if (!rw) ind("gas", "Gasspeicher", "grau", "Keine Speicherdaten.", null, "GIE AGSI+", rG, { deckel: "gelb" });
    else if (istAlt(gt, MAX_ALTER.gas)) ind("gas", "Gasspeicher", "grau", "Speicherdaten veraltet, zählen nicht.", gt, "GIE AGSI+", rG, { deckel: "gelb" });
    else {
      var z = rw.ziel || {}, gs = rw.tage_aktuell != null && rw.tage_aktuell < 30 ? "rot" : z.tage_bis_marke != null && z.tage_bis_marke < z.tage_bis_stichtag ? "gelb" : "gruen";
      ind("gas", "Gasspeicher", gs, "Füllstand " + zahl(rw.fuellstand_prozent, 0) + " %" + (gs !== "gruen" && z.marke_ca_datum ? "; bei gleichbleibender Ausspeicherung etwa ab " + new Date(z.marke_ca_datum).toLocaleDateString("de-DE", { day: "numeric", month: "long" }) + " unter 30 %" : "") + ". Kein direkter Stromwert.", gt, "GIE AGSI+ (Gastag)", rG, { deckel: "gelb", wert: zahl(rw.fuellstand_prozent, 0) + " %" });
    }
    // Ausland (nur Info)
    var fl = U && U.fluesse, sum = fl && fl.laender.filter(function (x) { return x.name === "sum"; })[0];
    var rA = "Nur Information, zählt nicht: für Stromflüsse gibt es keinen belegten Warnwert.";
    if (!sum) ind("ausland", "Ausland (Stromflüsse)", "grau", "Keine Flussdaten.", null, "Energy-Charts (CC BY 4.0)", rA, { nurInfo: true });
    else ind("ausland", "Ausland (Stromflüsse)", istAlt(fl.zeit * 1000, MAX_ALTER.fluesse) ? "grau" : "info", "Summe aller Grenzen " + zahl(sum.gw, 1) + " GW (Vorzeichen laut Energy-Charts; ob Import oder Export, ist nicht geprüft)." + (istAlt(fl.zeit * 1000, MAX_ALTER.fluesse) ? " Veraltet." : ""), fl.zeit * 1000, "Energy-Charts (CC BY 4.0)", rA, { nurInfo: true, wert: zahl(sum.gw, 1) + " GW" });
    // Sonnensturm: gemessener Kp-Wert (NOAA, Browser) und NOAA-Vorhersage (weltraumwetter.json, 3 Tage)
    var rK = "Gelb: gemessener Kp ab 7 oder NOAA-Vorhersage G3 in den nächsten 3 Tagen. Rot: Kp ab 8 oder Vorhersage G4 oder G5. Messwert älter als 6 h zählt nicht, Vorhersage älter als 12 h ebenfalls.", k = ext.kp && ext.kp.ok && ext.kp.d;
    var ww = D.weltraumwetter, wwOk = ww && ww.g_max_3_tage != null && !istAlt(Date.parse(ww.stand), 12 * STD);
    var kOk = k && !istAlt(k.t, MAX_ALTER.kp), sK = kOk ? (k.kp >= 8 ? "rot" : k.kp >= 7 ? "gelb" : "gruen") : null, sG = wwOk ? (ww.g_max_3_tage >= 4 ? "rot" : ww.g_max_3_tage >= 3 ? "gelb" : "gruen") : null;
    if (!kOk && !wwOk) ind("kp", "Sonnensturm", "grau", k ? "Messwert und Vorhersage veraltet, zählen nicht." : "Keine Daten: " + grundVon("kp") + ".", k ? k.t : null, "NOAA SWPC", rK);
    else ind("kp", "Sonnensturm", [sK, sG].filter(Boolean).reduce(hoeher, "gruen"), (kOk ? "Gemessen: Kp " + zahl(k.kp, 1) + " (3-h-Wert). " : "") + (wwOk ? "Vorhersage bis " + F.tagKurz(Date.parse(ww.g_vorhersage_3_tage[ww.g_vorhersage_3_tage.length - 1].datum + "T12:00:00Z")) + ": höchste Stufe G" + ww.g_max_3_tage + (ww.kp_max_3_tage != null ? " (Kp bis etwa " + zahl(ww.kp_max_3_tage, 1) + ")" : "") + "." : "Keine aktuelle Vorhersage."), kOk ? k.t : Date.parse(ww.stand), "NOAA SWPC", rK, { wert: wwOk ? "G" + ww.g_max_3_tage + " erwartet" : "Kp " + zahl(k.kp, 1) });
    // Unwetter
    var rW = "Gelb: gültige DWD-Warnung Stufe 3 (Unwetter), Rot: Stufe 4. Angekündigte zählen erst, wenn sie gelten.", w = ext.dwd && ext.dwd.ok && ext.dwd.d, name = EB()[ebene].name;
    if (!w) ind("dwd", "Unwetter", "grau", "Keine Daten: " + grundVon("dwd") + ".", null, "Deutscher Wetterdienst", rW);
    else if (istAlt(w.zeit, MAX_ALTER.dwd)) ind("dwd", "Unwetter", "grau", "Warnliste veraltet, zählt nicht.", w.zeit, "Deutscher Wetterdienst", rW);
    else {
      var hier = w.alle.filter(function (x) { return ebene === "ohv" ? /Oberhavel/.test(x.region) : ebene === "bb" ? x.land === "Brandenburg" : true; });
      var jetzt = Date.now(), gilt = hier.filter(function (x) { return (!x.start || x.start <= jetzt) && (!x.end || x.end > jetzt); }), bald = hier.filter(function (x) { return x.start > jetzt; });
      var mx = gilt.reduce(function (m, x) { return Math.max(m, x.stufe); }, 0);
      var arten = gilt.filter(function (x) { return x.stufe === mx; }).map(function (x) { return x.ereignis; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).slice(0, 3);
      ind("dwd", "Unwetter", mx >= 4 ? "rot" : mx >= 3 ? "gelb" : "gruen", (gilt.length ? gilt.length + " gültige Warnung(en) für " + name + ", höchste Stufe " + mx + " (" + arten.join(", ").toLowerCase() + ")." : "Keine gültige Warnung für " + name + ".") + (bald.length ? " " + bald.length + " angekündigt." : ""), w.zeit, "Deutscher Wetterdienst", rW, { wert: gilt.length + " Warn." });
    }
    // Aktuelle Ausfälle (Lagebild aus dem Reiter Ausfälle): Deutschland und Nachbarländer
    var rL = "Höchste Stufe des Lagebilds (Reiter Ausfälle). Deutschland: Stufe 2 (auffällig) gelb, Stufe 3 (großflächig) rot. Nachbarländer zählen höchstens gelb (Stufe 3). Lagebild älter als " + Math.round(window.Schwellen.ausfallVeraltet / MIN) + " min zählt nicht.";
    var sa = D.stromausfall, NB = ["DK", "PL", "CZ", "AT", "CH", "FR", "LU", "BE", "NL"];
    if (!sa || !sa.laender || !sa.stand) ind("ausfaelle", "Aktuelle Ausfälle (DE + Nachbarn)", "grau", "Kein Lagebild vorhanden.", null, "Lagebild (Reiter Ausfälle)", rL);
    else if (istAlt(Date.parse(sa.stand), window.Schwellen.ausfallVeraltet)) ind("ausfaelle", "Aktuelle Ausfälle (DE + Nachbarn)", "grau", "Lagebild veraltet (Stand " + F.uhr(Date.parse(sa.stand)) + "), zählt nicht.", Date.parse(sa.stand), "Lagebild (Reiter Ausfälle)", rL);
    else {
      var Ls = sa.laender, de0 = Ls.DE ? Ls.DE.stufe : 0, nb = NB.filter(function (c) { return Ls[c] && Ls[c].stufe >= 2; }), nbMax = nb.reduce(function (m, c) { return Math.max(m, Ls[c].stufe); }, 0);
      var sd = de0 >= 3 ? "rot" : de0 >= 2 ? "gelb" : "gruen", sn = nbMax >= 3 ? "gelb" : "gruen", stA = hoeher(sd, sn);
      var nbT = nb.map(function (c) { return Ls[c].name + " (Stufe " + Ls[c].stufe + ")"; }).join(", ");
      ind("ausfaelle", "Aktuelle Ausfälle (DE + Nachbarn)", stA, "Deutschland: Stufe " + de0 + " von 3" + (Ls.DE && Ls.DE.gruende && Ls.DE.gruende.length ? " (" + Ls.DE.gruende.join(", ") + ")" : "") + ". " + (nb.length ? "Nachbarn auffällig: " + nbT + "." : "Nachbarländer ruhig."), Date.parse(sa.stand), "Lagebild (Reiter Ausfälle)", rL, { wert: "DE Stufe " + de0 });
    }
    // Frankreich: Kernkraft und Austausch (nur Information)
    var rFr = "Nur Information, zählt nicht: Frankreich liefert bei hoher Kernkraftleistung Strom ins Netz der Nachbarn; ein belegter Warnwert fehlt.", fr = D.frankreich;
    if (!fr || fr.kernkraft_mw == null) ind("frankreich", "Frankreich (Kernkraft)", "grau", "Keine Daten.", null, "RTE éCO2mix über ODRE", rFr, { nurInfo: true });
    else {
      var frT = Date.parse(fr.zeit), frAlt = istAlt(frT, 3 * STD), ex = fr.export_mw != null ? fr.export_mw : (fr.austausch_mw != null ? -fr.austausch_mw : null);
      ind("frankreich", "Frankreich (Kernkraft)", frAlt ? "grau" : "info", "Kernkraft " + zahl(fr.kernkraft_mw / 1000, 1) + " GW (rund 61 GW installiert)" + (ex != null ? ex >= 0 ? ", Export " + zahl(ex / 1000, 1) + " GW" : ", Import " + zahl(-ex / 1000, 1) + " GW" : "") + (fr.co2_g_kwh != null ? ", " + fr.co2_g_kwh + " g CO₂/kWh" : "") + "." + (frAlt ? " Veraltet." : ""), frT, "RTE éCO2mix über ODRE (Licence Ouverte 2.0)", rFr, { nurInfo: true, wert: zahl(fr.kernkraft_mw / 1000, 0) + " GW" });
    }
    return L;
  }
  var STUFE = { gruen: ["✓", "unauffällig", "Ruhig"], gelb: ["!", "auffällig", "Erhöht"], rot: ["▲", "kritisch", "Hoch"], grau: ["?", "keine Daten", "Unklar"], info: ["i", "Info", "Info"] };
  var KURZ = { freq: "Frequenz", preis: "Preis", netzlast: "Netzlast", dunkel: "Flaute", gas: "Gas", ausland: "Ausland", kp: "Sonne", dwd: "Wetter", ausfaelle: "Ausfälle", frankreich: "FR-Atom" };
  function lageText(ind, G) {
    var auff = ind.filter(function (x) { return !x.nurInfo && (x.stufe === "gelb" || x.stufe === "rot"); }).sort(function (a, b) { return RANG[b.stufe] - RANG[a.stufe]; });
    if (G.stufe === "grau") return "Zu wenige aktuelle Daten für eine Stufe.";
    return auff.length ? "Auffällig: " + auff.map(function (x) { return x.name; }).join(", ") + "." : "Keine der Anzeigen ist auffällig.";
  }
  var punkte = function (ind) { return '<span class="r-punkte">' + ind.map(function (x) { return '<span class="' + x.stufe + '"><i></i>' + KURZ[x.key] + "</span>"; }).join("") + "</span>"; };

  /* ---------- Kachel auf "Lage" ---------- */
  function kachel() {
    var el = $("#risiko-kachel"); if (!el) return;
    var ind = indikatoren(), G = gesamtAmpel(ind), neu = el.getAttribute("data-ampel") !== G.stufe;
    el.setAttribute("data-ampel", G.stufe);
    el.innerHTML = '<span class="r-ring' + (neu ? " neu" : "") + '" aria-hidden="true">' + STUFE[G.stufe][0] + '</span><span class="r-text"><span class="m-t">Stromnetz heute · Blackout-Risiko</span><b>' + STUFE[G.stufe][2] + (G.unvollstaendig ? ' <em>unvollständig ' + G.k + "/" + G.n + "</em>" : "") + "</b><small>" + esc(lageText(ind, G)) + "</small></span>" + punkte(ind);
  }

  /* ---------- Seite ---------- */
  var seite = null;
  function zeichne() {
    if (!seite) return;
    var ind = indikatoren(), G = gesamtAmpel(ind), fokus = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute("data-re");
    var sortiert = ind.slice().sort(function (a, b) { return (!!a.nurInfo - !!b.nurInfo) || RANG[b.stufe] - RANG[a.stufe]; });
    var erst = !seite.firstChild;
    seite.innerHTML =
      '<section class="kachel risiko-held" data-ampel="' + G.stufe + '"><div class="r-gross" aria-hidden="true"><i></i><i></i><b>' + STUFE[G.stufe][0] + "</b></div>" +
      '<div class="r-stufe">Risikostufe: ' + STUFE[G.stufe][2] + "</div><p>" + esc(lageText(ind, G)) + "</p>" +
      '<p class="meta">' + G.k + " von " + G.n + " Anzeigen aktuell" + (G.unvollstaendig ? ' · <strong class="unvoll">unvollständig</strong>' : "") + "</p></section>" +
      '<div class="segment" role="group" aria-label="Gebiet für Unwetterwarnungen">' + Object.keys(EB()).map(function (k) { return '<button type="button" data-re="' + k + '" aria-pressed="' + (k === ebene) + '">' + esc(EB()[k].name) + "</button>"; }).join("") + "</div>" +
      sortiert.map(function (x, i) {
        return '<section class="kachel indikator ' + x.stufe + '" style="--i:' + i + '"><div class="hero-kopf"><span class="hero-ueber">' + esc(x.name) + '</span><span class="ampel ' + (x.stufe === "info" ? "grau" : x.stufe) + '"><b aria-hidden="true">' + STUFE[x.stufe][0] + "</b>" + (x.stufe === "grau" ? "zählt nicht" : STUFE[x.stufe][1]) + "</span></div>" +
          (x.wert && x.stufe !== "grau" ? '<div class="i-wert">' + x.wert + "</div>" : "") + "<p>" + esc(x.text) + "</p>" +
          '<p class="meta">Datenstand: ' + (x.t ? zeit(x.t) + " (" + alter(x.t) + ")" : "fehlt") + " · " + esc(x.quelle) + "</p><details><summary>Wann wird es gelb oder rot?</summary><p class=\"meta\">" + esc(x.regel) + "</p></details></section>";
      }).join("") +
      '<section class="kachel"><h3>Warum keine Prozentzahl?</h3><p class="meta">Wie wahrscheinlich ein Blackout ist, lässt sich nicht seriös beziffern: großflächige Ausfälle sind sehr selten, und Auslöser wie Anschläge oder Schaltfehler kündigen sich nicht an. Die Stufe zeigt nur, ob Netz, Markt, Wetter oder Versorgung gerade auffällig sind. Auch "Hoch" heißt nicht, dass ein Ausfall bevorsteht, und "Ruhig" schließt keinen aus. Verbindlich sind Warnungen der Behörden (NINA, KATWARN) und der Netzbetreiber. Die Schwellen sind überwiegend eigene Festlegungen.</p></section>' +
      '<div class="zeilen"><button type="button" class="zeile" data-sicht="vorsorge"><span class="z-t">Vorsorge-Checkliste<small>Was man für einige Tage ohne Strom braucht</small></span><span class="z-w">›</span></button><button type="button" class="zeile" data-sicht="region"><span class="z-t">Region<small>Oberhavel, Brandenburg, Deutschland: bekannte Ereignisse</small></span><span class="z-w">›</span></button><button type="button" class="zeile" data-sicht="frequenz"><span class="z-t">Netzfrequenz<small>Verlauf und Sprünge</small></span><span class="z-w">›</span></button></div>';
    if (erst) $$(".indikator", seite).forEach(function (e) { e.classList.add("rein"); });
    if (fokus) { var f = $('[data-re="' + fokus + '"]', seite); if (f) f.focus({ preventScroll: true }); }
  }
  var timer;
  function neuZeichnen() { clearTimeout(timer); timer = setTimeout(function () { try { kachel(); var d = seite && $("details[open]", seite); if (!d) zeichne(); } catch (e) { A().log("fehler", "Risiko-Anzeige: " + e.message); } }, 80); }
  function laden(erzwingen) {
    return Promise.all([window.Netz.laden(2).then(neuZeichnen), A().sicher(["strom", "reichweite", "gas_speicher", "netz_umfeld", "strom_prognose", "weltraumwetter", "frankreich", "stromausfall"]).then(neuZeichnen), ladeExtern(erzwingen)]);
  }
  window.Risiko = { kachel: neuZeichnen, laden: laden, gesamtAmpel: gesamtAmpel, freqAuswertung: freqAuswertung };
  window.Sichten.risiko = {
    titel: "Blackout-Risiko",
    auf: function (ziel) {
      seite = document.createElement("div"); seite.className = "sicht"; ziel.appendChild(seite);
      seite.addEventListener("click", function (e) { var b = e.target.closest("[data-re]"); if (!b) return; ebene = b.getAttribute("data-re"); try { localStorage.setItem("energie.risiko.ebene", ebene); } catch (x) { } A().log("bedienung", "Risiko-Gebiet " + EB()[ebene].name); zeichne(); kachel(); });
      zeichne(); laden();
    },
    tick: function () { if (A().neuerLauf) laden(); neuZeichnen(); },
    zu: function () { seite = null; }
  };

  /* ---------- Vorsorge ---------- */
  function stand() { try { var s = JSON.parse(localStorage.getItem("energie.vorsorge") || "{}"); return { p: s.p || 2, ok: s.ok || {} }; } catch (e) { return { p: 2, ok: {} }; } }
  window.Sichten.vorsorge = {
    titel: "Vorsorge-Checkliste",
    auf: function (ziel) {
      var el = document.createElement("div"); el.className = "sicht"; ziel.appendChild(el);
      function bau() {
        var s = stand(), C = window.RegionDaten.CHECKLISTE, n = C.filter(function (x) { return s.ok[x.id]; }).length;
        el.innerHTML = '<section class="kachel"><div class="hero-kopf"><span class="hero-ueber">Erledigt</span><b>' + n + " von " + C.length + '</b></div><div class="balken"><i style="transform:scaleX(' + (n / C.length) + ')"></i></div>' +
          '<div class="personen"><span>Personen im Haushalt</span><button type="button" class="knopf" data-p="-1" aria-label="weniger">−</button><b>' + s.p + '</b><button type="button" class="knopf" data-p="1" aria-label="mehr">+</button></div></section>' +
          '<div class="zeilen">' + C.map(function (x) {
            return '<button type="button" class="zeile haken" role="checkbox" aria-checked="' + !!s.ok[x.id] + '" data-c="' + x.id + '"><i aria-hidden="true">✓</i><span class="z-t">' + esc(x.text) + (x.menge ? "<small>" + esc(x.menge(s.p)) + "</small>" : "") + "<small>" + (x.beleg === "belegt" ? "belegt" : "unbestätigt") + (x.hinweis ? " · " + esc(x.hinweis) : "") + "</small></span></button>";
          }).join("") + '</div><p class="meta">Grundlage: Ratgeber des Bundesamts für Bevölkerungsschutz (BBK). Die Haken bleiben nur auf diesem Gerät.</p>';
      }
      el.addEventListener("click", function (e) {
        var b = e.target.closest("button"); if (!b) return; var s = stand(), sel;
        if (b.hasAttribute("data-p")) { s.p = Math.max(1, Math.min(12, s.p + +b.getAttribute("data-p"))); sel = '[data-p="' + b.getAttribute("data-p") + '"]'; }
        else if (b.hasAttribute("data-c")) { var id = b.getAttribute("data-c"); s.ok[id] = !s.ok[id]; sel = '[data-c="' + id + '"]'; }
        else return;
        try { localStorage.setItem("energie.vorsorge", JSON.stringify(s)); } catch (x) { }
        bau(); $(sel, el).focus({ preventScroll: true });
      });
      bau();
    },
    zu: function () { }
  };

  /* ---------- Region ---------- */
  window.Sichten.region = {
    titel: "Region",
    auf: function (ziel) {
      var el = document.createElement("div"); el.className = "sicht"; ziel.appendChild(el);
      var wahl = ebene, R = { ohv: 0, bb: 1, de: 2 };
      function bau() {
        var E = EB()[wahl], er = window.RegionDaten.EREIGNISSE.filter(function (x) { return R[x.ebene] <= R[wahl]; });
        el.innerHTML = '<div class="segment" role="group" aria-label="Gebiet">' + Object.keys(EB()).map(function (k) { return '<button type="button" data-rg="' + k + '" aria-pressed="' + (k === wahl) + '">' + esc(EB()[k].name) + "</button>"; }).join("") + "</div>" +
          '<section class="kachel"><h3>Kurz gesagt: ' + esc(E.name) + '</h3><ul class="plain">' + E.fazit.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul></section>" +
          '<section class="kachel"><h3>Bekannte Ereignisse und Orte</h3>' + er.map(function (x) { return '<div class="ort"><b>' + esc(x.titel) + "</b><p>" + esc(x.text) + '</p><p class="meta">' + esc(x.ort) + " · " + esc(x.beleg) + "</p></div>"; }).join("") + '</section><p class="meta">Eigene Recherche, Stand 28.11.2026. Die Einordnungen sind eigene Einschätzungen, keine Behördenwerte.</p>';
      }
      el.addEventListener("click", function (e) { var b = e.target.closest("[data-rg]"); if (!b) return; wahl = b.getAttribute("data-rg"); bau(); $('[data-rg="' + wahl + '"]', el).focus({ preventScroll: true }); });
      bau();
    },
    zu: function () { }
  };
})();
