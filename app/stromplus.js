/* Energie Brandenburg · StromPlus (v1.5.0): Lage-Kopf (Stromampel, Wetterwarnungen, StromGedacht, günstigstes 3-h-Fenster)
 * und Kacheln im Reiter Strom (Heute seit 00:00, Mix gruppiert, Erneuerbaren-Prognose, Netzbelastung, Pumpspeicher, Regelzonen).
 * Daten: ../data/strom_plus.json (stündlich, scripts/lage_plus.py) und strom.json (Börsenpreis). */
(function () {
  "use strict";
  function A() { return window.EnergieApp; }
  function F() { return window.Fmt; }
  function esc(s) { return F().esc(s); }
  function zahl(v, n) { return F().zahl(v, n); }
  function P() { return A().daten.strom_plus || null; }
  function bb() { return document.body.classList.contains("scope-bb"); }
  function wt(ms) { return new Date(ms).toLocaleDateString("de-DE", { weekday: "short" }); }
  function hh(ms) { return String(new Date(ms).getHours()).padStart(2, "0"); }
  function veraltet(p, h) { return !p || !p.stand || Date.now() - Date.parse(p.stand) > h * 36e5; }

  var AMPEL = [{ n: "rot", t: "Wenig Erneuerbare, Strom ist knapp", c: "rot" }, { n: "gelb", t: "Mittlerer Anteil", c: "gelb" }, { n: "grün", t: "Viel Erneuerbare", c: "gruen" }, { n: "grün", t: "Sehr viel Erneuerbare", c: "gruen" }];
  var SG = { "-1": ["Strom reichlich", "gruen"], "1": ["Normalbetrieb", "gruen"], "2": ["Netz angespannt", "gelb"], "3": ["Strom sparen", "gelb"], "4": ["Strom dringend sparen", "rot"] };

  /* günstigstes 3-Stunden-Fenster: aus strom.json (laufende Stunde + bekannte Zukunft, Day-Ahead) */
  function guenstig() {
    var s = A().daten.strom; if (!s) return null;
    var pts = [], jetzt = Date.now() / 1000;
    if (s.preis_aktuell && s.preis_aktuell.zeit_ms) pts.push([s.preis_aktuell.zeit_ms / 1000, s.preis_aktuell.eur_mwh]);
    (s.preis_zukunft || []).forEach(function (p) { if (!pts.length || p[0] > pts[pts.length - 1][0]) pts.push(p); });
    pts = pts.filter(function (p) { return p[1] != null && p[0] + 3600 > jetzt; }).sort(function (a, b) { return a[0] - b[0]; });
    var best = null;
    for (var i = 0; i + 2 < pts.length; i++) {
      if (pts[i + 2][0] - pts[i][0] !== 7200) continue;
      var m = (pts[i][1] + pts[i + 1][1] + pts[i + 2][1]) / 3;
      if (!best || m < best.m) best = { von: pts[i][0] * 1000, m: m };
    }
    return best;
  }

  /* ---------- Lage-Kopf ---------- */
  function kopf() {
    var el = document.getElementById("lagekopf"); if (!el) return;
    var p = P(), t = [];
    var amp = p && p.ampel && !veraltet(p, 4) ? p.ampel : null;
    if (amp) { var a = AMPEL[Math.max(0, Math.min(3, amp.signal))]; t.push(['strom', 'Stromampel', '<i class="lk-punkt ' + a.c + '"></i>' + a.n, zahl(amp.anteil_prozent, 0) + " % erneuerbar · " + a.t]); }
    else t.push(['strom', 'Stromampel', "–", "keine aktuellen Daten"]);
    var dw = p && p.dwd && !veraltet(p, 4) ? p.dwd : null;
    if (dw) {
      var l = bb() ? dw.laender.Brandenburg : null, n = bb() ? (l ? l.warnungen.filter(function (e) { return e.stufe >= 2; }).length : 0) : dw.anzahl_ab_stufe2;
      t.push(['karte', 'Wetterwarnungen', '<i class="lk-punkt ' + (n ? "gelb" : "gruen") + '"></i>' + (n ? n : "keine"), (bb() ? "Brandenburg" : "Deutschland") + ", ab Stufe 2 (DWD)"]);
    } else t.push(['karte', 'Wetterwarnungen', "–", "keine aktuellen Daten"]);
    var sg = p && p.stromgedacht && !veraltet(p, 4) ? p.stromgedacht : null, sgi = sg ? (SG[String(sg.state)] || ["Zustand " + sg.state, "gelb"]) : null;
    t.push(['strom', 'StromGedacht', sgi ? '<i class="lk-punkt ' + sgi[1] + '"></i>' + sgi[0] : "–", "Netzampel Baden-Württemberg (TransnetBW)"]);
    var g = guenstig();
    t.push(['strom', 'Günstigstes 3-h-Fenster', g ? wt(g.von) + " " + hh(g.von) + "–" + hh(g.von + 3 * 36e5) + " Uhr" : "–", g ? "Ø " + zahl(g.m, 0) + " €/MWh (Börse, Day-Ahead)" : "noch keine Preise für morgen"]);
    el.innerHTML = t.map(function (x, i) { return '<button type="button" class="lk" data-s="' + x[0] + '" style="--i:' + i + '"><span class="lk-t">' + x[1] + '</span><b>' + x[2] + '</b><small>' + esc(x[3]) + "</small></button>"; }).join("");
  }

  /* ---------- Strom-Reiter ---------- */
  var KARTEN = [["cHeute", "Heute seit 00:00"], ["cMixG", "Strommix jetzt"], ["cRenProg", "Erneuerbare in den nächsten Stunden"], ["cBelast", "Netzbelastung"], ["cPumpe", "Pumpspeicher (Schätzung)"], ["cRegel", "Last je Regelzone"]];
  function bauenStrom(s) {
    KARTEN.forEach(function (k) {
      var c = document.createElement("section"); c.className = "kachel st"; c.id = k[0]; c.setAttribute("data-scope", "de");
      c.innerHTML = "<h3>" + esc(k[1]) + '</h3><div class="body"><p class="meta">Lädt …</p></div>'; s.appendChild(c);
    });
    render();
  }
  function set(id, html) { var e = document.querySelector("#" + id + " .body"); if (e) e.innerHTML = html; }
  function fehl(p, teil) { return p && p.fehler_teile && p.fehler_teile[teil] ? '<p class="hint err">Abruf fehlgeschlagen: ' + esc(p.fehler_teile[teil].slice(0, 120)) + "</p>" : '<p class="hint">Noch keine Daten (kommen beim nächsten Abruf).</p>'; }
  function stand(p, q) { return '<p class="meta">Stand ' + F().uhr(Date.parse(p.stand)) + " Uhr · " + q + "</p>"; }

  function renderHeute(p) {
    var h = p && p.heute && p.heute.seit_mitternacht;
    if (!h) return set("cHeute", fehl(p, "heute"));
    var kachel = function (w, e, u) { return '<div class="sp-k"><b>' + w + "</b><small>" + e + "</small><span>" + u + "</span></div>"; };
    set("cHeute", '<div class="sp-grid">' +
      kachel(zahl(h.verbrauch_gwh, 0), "GWh", "Stromverbrauch") + kachel(zahl(h.ren_anteil_last_prozent, 0) + " %", "erneuerbar", "Anteil an der Last") +
      kachel(h.boersenwert_mio_eur != null ? zahl(h.boersenwert_mio_eur, 0) : "–", "Mio. €", "Börsenwert der Last") + kachel(h.preis_ct_kwh != null ? zahl(h.preis_ct_kwh, 1) : "–", "ct/kWh", "Ø Börsenpreis (lastgewichtet)") +
      kachel(zahl(h.co2_t / 1000, 0), "kt CO₂", "aus der Stromerzeugung") + kachel(zahl(h.co2_g_kwh, 0), "g/kWh", "Ø Emission, direkt") + "</div>" +
      '<p class="meta">Seit 00:00 Uhr bis ' + F().uhr(h.bis_ts * 1000) + ' Uhr. ' + esc(p.heute.hinweis_co2) + "</p>" + stand(p, "Energy-Charts (Fraunhofer ISE), CC BY 4.0"));
  }
  function renderMix(p) {
    var m = p && p.heute && p.heute.mix_jetzt;
    if (!m) return set("cMixG", fehl(p, "heute"));
    var sum = function (l) { return l.reduce(function (s, x) { return s + x.mw; }, 0); }, ren = sum(m.erneuerbar), fos = sum(m.fossil), sp = sum(m.speicher), ges = ren + fos + sp || 1;
    var FARBE = { "Wind an Land": "#4fb3ff", "Wind auf See": "#8fa8ff", "Sonne": "#ffd23f", "Biomasse": "#9bd650", "Laufwasser": "#36c2e0", "Speicherwasser": "#5ad0c0", "Erdwärme": "#ff8fb0", "Pumpspeicher": "#3ddc84", "Braunkohle": "#c98b55", "Steinkohle": "#b3b9c4", "Erdgas": "#ff9a3c", "Kuppelgas": "#ffb870", "Öl": "#e27bff", "Abfall": "#b48cff", "Sonstige": "#8a909b" };
    var seg = m.erneuerbar.concat(m.speicher, m.fossil).sort(function (a, b) { return 0; });
    var balken = '<div class="sp-bal" role="img" aria-label="Strommix, gruppiert in erneuerbar und fossil">' + seg.map(function (x, i) { return '<span style="flex:' + x.mw + ';background:' + (FARBE[x.n] || "#888") + ';--i:' + i + '" title="' + esc(x.n) + " " + zahl(x.mw, 0) + ' MW"></span>'; }).join("") + "</div>";
    var gruppe = function (titel, l, summe, klasse) {
      if (!l.length) return "";
      return '<div class="sp-gr ' + klasse + '"><div class="sp-gk"><span>' + titel + "</span><b>" + zahl(summe / 1000, 1) + " GW · " + zahl(summe / ges * 100, 0) + " %</b></div>" + l.slice().sort(function (a, b) { return b.mw - a.mw; }).map(function (x, i) {
        return '<div class="sp-z"><span><i style="background:' + (FARBE[x.n] || "#888") + '"></i>' + esc(x.n) + '</span><span class="sp-b"><b style="width:' + Math.max(2, x.mw / Math.max(ren, fos, 1) * 100).toFixed(0) + "%;background:" + (FARBE[x.n] || "#888") + ';--i:' + i + '"></b></span><em>' + zahl(x.mw, 0) + " MW</em></div>";
      }).join("") + "</div>";
    };
    set("cMixG", '<div class="big">' + zahl(m.ren_anteil_last_prozent, 0) + ' <span class="unit">% der Last erneuerbar</span></div>' +
      '<p class="meta" style="margin-top:4px">Last ' + zahl(m.last_mw / 1000, 1) + " GW · Handelssaldo " + (m.handel_mw != null ? (m.handel_mw > 0 ? "Import " : "Export ") + zahl(Math.abs(m.handel_mw) / 1000, 1) + " GW" : "–") + " · Messwerte von " + F().uhr(m.ts * 1000) + " Uhr</p>" + balken +
      gruppe("Erneuerbar", m.erneuerbar, ren, "ren") + gruppe("Speicher", m.speicher, sp, "spei") + gruppe("Fossil", m.fossil, fos, "fos") + stand(p, "Energy-Charts (Fraunhofer ISE), CC BY 4.0 · Deutschland, nicht Brandenburg"));
  }
  function renderProg(p) {
    var r = p && p.ren_prognose;
    if (!r || !r.stunden.length) return set("cRenProg", fehl(p, "ren_prognose"));
    var jetzt = Date.now() / 1000, pts = r.stunden.filter(function (z) { return z[0] >= jetzt - 3600; }).slice(0, 49);
    if (pts.length < 6) pts = r.stunden.slice(-48);
    var W = 340, H = 130, L = 30, Rr = 6, T = 8, B = 18, pw = W - L - Rr, ph = H - T - B, t0 = pts[0][0], t1 = pts[pts.length - 1][0];
    var X = function (t) { return L + (t - t0) / (t1 - t0) * pw; }, Y = function (v) { return T + (1 - Math.min(100, Math.max(0, v)) / 100) * ph; };
    var lin = pts.map(function (z, i) { return (i ? "L" : "M") + X(z[0]).toFixed(1) + " " + Y(z[1]).toFixed(1); }).join(""), fl = lin + "L" + X(t1).toFixed(1) + " " + Y(0) + "L" + X(t0).toFixed(1) + " " + Y(0) + "Z";
    var raster = [0, 50, 100].map(function (v) { return '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" class="sp-gi"/><text x="' + (L - 4) + '" y="' + (Y(v) + 3.5) + '" class="sp-ax" text-anchor="end">' + v + "</text>"; }).join("");
    var tage = ""; for (var t = Math.ceil(t0 / 86400) * 86400; t < t1; t += 86400) { var d = new Date(t * 1000); d.setHours(0, 0, 0, 0); var x = X(d.getTime() / 1000); if (x > L + 10 && x < W - 20) tage += '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" class="sp-gi"/><text x="' + x.toFixed(1) + '" y="' + (H - 4) + '" class="sp-ax" text-anchor="middle">' + wt(d.getTime()) + "</text>"; }
    for (var t6 = Math.ceil(t0 / 21600) * 21600; t6 < t1; t6 += 21600) { var d6 = new Date(t6 * 1000); if (d6.getHours() === 0) continue; var x6 = X(t6); if (x6 > L + 8 && x6 < W - 14) tage += '<text x="' + x6.toFixed(1) + '" y="' + (H - 4) + '" class="sp-ax" text-anchor="middle">' + String(d6.getHours()).padStart(2, "0") + "</text>"; }
    var kopfEl = document.querySelector("#cRenProg h3"); if (kopfEl) kopfEl.textContent = "Erneuerbare in den nächsten " + Math.round((t1 - jetzt) / 3600) + " Stunden";
    var mn = pts.reduce(function (a, z) { return z[1] < a[1] ? z : a; }), mx = pts.reduce(function (a, z) { return z[1] > a[1] ? z : a; });
    set("cRenProg", '<svg viewBox="0 0 ' + W + " " + H + '" class="sp-svg" role="img" aria-label="Prognose des Erneuerbaren-Anteils an der Last"><defs><linearGradient id="spg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3ddc84" stop-opacity=".55"/><stop offset="1" stop-color="#3ddc84" stop-opacity="0"/></linearGradient></defs>' + raster + tage +
      '<path d="' + fl + '" fill="url(#spg)"/><path d="' + lin + '" class="sp-lin" pathLength="1"/><line x1="' + X(jetzt).toFixed(1) + '" x2="' + X(jetzt).toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '" class="sp-jetzt"/></svg>' +
      '<p class="meta">Anteil der Erneuerbaren an der Last in %. Niedrigster Wert ' + zahl(mn[1], 0) + " % (" + wt(mn[0] * 1000) + " " + hh(mn[0] * 1000) + " Uhr), höchster " + zahl(mx[1], 0) + " % (" + wt(mx[0] * 1000) + " " + hh(mx[0] * 1000) + " Uhr). Weiße Linie: jetzt. Bei niedrigen Werten laufen mehr Kohle- und Gaskraftwerke.</p>" + stand(p, "Energy-Charts (Fraunhofer ISE), CC BY 4.0"));
  }
  function renderBelast(p) {
    var b = p && p.belastung;
    if (!b || b.index == null) return set("cBelast", fehl(p, "belastung"));
    var N = { last: "Last", wind: "Wind (Nord→Süd)", frequenz: "Frequenz", grenzfluss: "Grenzfluss" }, c = b.index >= 80 ? "rot" : b.index >= 60 ? "gelb" : "gruen";
    set("cBelast", '<div class="big">' + b.index + ' <span class="unit">von 100 · ' + esc(b.stufe) + '</span></div><div class="sp-skala ' + c + '"><span style="width:' + b.index + '%"></span></div>' +
      '<div class="sp-teile">' + Object.keys(N).map(function (k) { return '<div><span>' + N[k] + '</span><span class="sp-b"><b style="width:' + Math.max(2, b.teile[k]) + '%"></b></span><em>' + b.teile[k] + "</em></div>"; }).join("") + "</div>" +
      '<p class="meta">' + esc(b.hinweis) + " Gelb im Blackout-Risiko ab 80, rot ab 92.</p>" + stand(p, "Energy-Charts, eigene Rechnung"));
  }
  function renderPumpe(p) {
    var s = p && p.pumpspeicher;
    if (!s) return set("cPumpe", fehl(p, "pumpspeicher"));
    var v = s.verlauf_7t, W = 340, H = 64, mn = 0, mx = 100, X = function (i) { return 4 + i / Math.max(1, v.length - 1) * (W - 8); }, Y = function (x) { return 4 + (1 - x / 100) * (H - 8); };
    var lin = v.map(function (z, i) { return (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(z[1]).toFixed(1); }).join("");
    set("cPumpe", '<div class="big">≈ ' + zahl(s.fuell_prozent, 0) + ' <span class="unit">% Füllung (Schätzung)</span></div><p class="meta" style="margin-top:4px">Netto letzte 24 h: ' + (s.netto_24h_gwh >= 0 ? "+" : "−") + zahl(Math.abs(s.netto_24h_gwh), 1) + " GWh eingespeichert (Kapazität rund " + s.kapazitaet_gwh + ' GWh)</p>' +
      '<svg viewBox="0 0 ' + W + " " + H + '" class="sp-svg" role="img" aria-label="Geschätzte Pumpspeicher-Füllung, 7 Tage"><path d="' + lin + '" class="sp-lin" style="stroke:#36c2e0" pathLength="1"/></svg>' +
      '<p class="meta">' + esc(s.hinweis) + "</p>" + stand(p, "SMARD (BNetzA), CC BY 4.0"));
  }
  function renderRegel(p) {
    var r = p && p.regelzonen;
    if (!r) return set("cRegel", fehl(p, "regelzonen"));
    var mx = Math.max.apply(null, Object.keys(r.zonen).map(function (k) { return r.zonen[k].last_mw; })), E = { "50Hertz": "Berlin, Brandenburg, MV, ST, TH, SN, HH", "Amprion": "NRW, RP, SL, Teile HE/BW/BY", "TenneT": "SH, NI, HB, HE, BY", "TransnetBW": "Baden-Württemberg" };
    set("cRegel", '<div class="sp-teile">' + Object.keys(r.zonen).sort(function (a, b) { return r.zonen[b].last_mw - r.zonen[a].last_mw; }).map(function (k) {
      return '<div class="sp-rz"><span>' + esc(k) + "<small>" + esc(E[k] || "") + '</small></span><span class="sp-b"><b style="width:' + (r.zonen[k].last_mw / mx * 100).toFixed(0) + '%' + (k === "50Hertz" ? ";background:var(--akzent)" : "") + '"></b></span><em>' + zahl(r.zonen[k].last_mw / 1000, 1) + " GW</em></div>";
    }).join("") + '</div><p class="meta">Netzlast je Übertragungsnetzbetreiber (Viertelstundenwert, einige 10 min Verzug). Brandenburg gehört zu 50Hertz.</p>' + stand(p, "SMARD (BNetzA), CC BY 4.0"));
  }
  function render() {
    kopf();
    if (!document.getElementById("cHeute")) return;
    var p = P();
    renderHeute(p); renderMix(p); renderProg(p); renderBelast(p); renderPumpe(p); renderRegel(p);
  }

  window.StromPlus = { render: render, kopf: kopf, bauenStrom: bauenStrom, laden: function () { return A().sicher(["strom_plus"]).then(render); } };
})();
