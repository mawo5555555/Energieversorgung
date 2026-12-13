/* Energie Brandenburg · App v1.0.0 · Darstellung der Detail-Kacheln.
 * Die geprüften render*-Funktionen der alten Seite (app.js v39), 1:1 übernommen: nur die Hülle (Laden, Tabs, Einklappen) fehlt hier.
 * Jede Funktion schreibt per set(id, html) in "#<id> .body"; die Kacheln stehen im Detail-Vorrat der App und werden in Sheets gezeigt. */
(function () {
  "use strict";
  var nf = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
  var nf0 = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 });
  var nf3 = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
  var nf2 = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function when(iso) {
    var d = new Date(iso); if (isNaN(d)) return "unbekannt";
    return d.toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) + " Uhr";
  }
  function set(id, html) { var el = document.querySelector("#" + id + " .body"); if (el) el.innerHTML = html; }
  function hint(t, bad) { return '<p class="hint' + (bad ? " err" : "") + '">' + esc(t) + "</p>"; }
  function errNote(d) { return d && d.fehler ? hint("Letzter Abruf fehlgeschlagen (" + when(d.fehler_stand) + "): " + String(d.fehler).slice(0, 140), true) : ""; }
  function meta(d, extra) { return '<p class="meta">' + (d && d.stand ? "Stand " + when(d.stand) : "") + (extra ? " · " + extra : "") + "</p>"; }
  function noData(d, what) { return !d || (!d.stand && !d.fehler) ? hint(what + ": noch keine Daten vorhanden.") : null; }

  function spark(points, opts) {
    opts = opts || {};
    var v = points.filter(function (p) { return p[1] != null; });
    if (v.length < 2) return "";
    var min = opts.min != null ? opts.min : Math.min.apply(null, v.map(function (p) { return p[1]; }));
    var max = opts.max != null ? opts.max : Math.max.apply(null, v.map(function (p) { return p[1]; }));
    if (max - min < (opts.minSpan || 0.0001)) { var m = (max + min) / 2, s = (opts.minSpan || 1) / 2; min = m - s; max = m + s; }
    var n = v.length, d = v.map(function (p, i) { return (i ? "L" : "M") + (i / (n - 1) * 300).toFixed(1) + " " + (58 - (p[1] - min) / (max - min) * 54).toFixed(1); }).join(" ");
    var mid = opts.mid != null ? '<line class="mid" x1="0" x2="300" y1="' + (58 - (opts.mid - min) / (max - min) * 54).toFixed(1) + '" y2="' + (58 - (opts.mid - min) / (max - min) * 54).toFixed(1) + '"/>' : "";
    return '<svg class="spark" viewBox="0 0 300 62" preserveAspectRatio="none" role="img" aria-label="' + esc(opts.label || "Verlauf") + '">' + mid + '<path d="' + d + '"/></svg>';
  }
  function bars(items, unit, max) {
    max = max || Math.max.apply(null, items.map(function (i) { return i[1] || 0; })) || 1;
    return items.map(function (i) {
      return '<div class="row"><span>' + esc(i[0]) + '</span><div class="bar"><span style="width:' + Math.max(0, Math.min(100, (i[1] || 0) / max * 100)).toFixed(1) + '%"></span></div><span class="val">' +
        (i[1] == null ? "–" : nf.format(i[1]) + (unit ? " " + unit : "")) + "</span></div>";
    }).join("");
  }
  /* Tacho-Farbe: gegen das Band der Vorjahre am selben Kalendertag (gas_historie.json); ohne Band: feste Schwellen */
  function farbeBand(pct, band) {
    if (band && band.lo != null && band.hi != null) return pct < band.lo - 5 ? "var(--red)" : pct < band.lo ? "var(--orange)" : "var(--green)";
    return pct < 30 ? "var(--red)" : pct < 60 ? "var(--orange)" : "var(--green)";
  }
  function gauge(pct, small, label, band) {
    var r = 44, c = 2 * Math.PI * r, f = Math.max(0, Math.min(100, pct)) / 100 * c;
    var col = farbeBand(pct, band);
    return '<svg viewBox="0 0 100 100" role="img" aria-label="' + esc(label || "Füllstand") + '"><circle class="track" cx="50" cy="50" r="' + r + '" fill="none" stroke-width="10"/>' +
      '<circle class="arc" cx="50" cy="50" r="' + r + '" fill="none" stroke-width="10" stroke-linecap="round" style="stroke:' + col + '" stroke-dasharray="' + f.toFixed(1) + " " + c.toFixed(1) + '"/></svg>';
  }
  function lastVal(series) { for (var i = series.length - 1; i >= 0; i--) if (series[i][1] != null) return series[i]; return null; }

  function bandHeute(hist, tag) {
    if (!hist || !hist.band || !tag) return null;
    var t = new Date(tag + "T12:00:00Z"), doy = Math.round((t - Date.UTC(t.getUTCFullYear(), 0, 0, 12)) / 864e5), best = null;
    hist.band.forEach(function (b) { if (b[1] != null && (!best || Math.abs(b[0] - doy) < Math.abs(best[0] - doy))) best = b; });
    return best && Math.abs(best[0] - doy) <= 3 ? { lo: best[1], hi: best[2] } : null;
  }
  function renderSpeicherDE(d, hist) {
    var nd = noData(d, "Gasspeicher"); if (nd) return set("cSpeicherDE", nd);
    var h = errNote(d), de = d.deutschland;
    if (!de) h += hint(d.hinweis || "Keine Speicherdaten.");
    else h += '<div class="gauge"><div>' + gauge(de.fuellstand_prozent, false, "Füllstand Deutschland", bandHeute(hist, de.gastag)) + '</div><div><div class="big">' + nf.format(de.fuellstand_prozent) + ' <span class="unit">%</span></div>' +
      '<div class="num">Deutschland gesamt</div><p class="meta" style="margin-top:4px">' + nf.format(de.gas_twh) + " von " + nf.format(de.kapazitaet_twh) + " TWh</p></div></div>" +
      (bandHeute(hist, de.gastag) ? '<p class="meta">Farbe: Vergleich mit dem Band der Vorjahre am selben Kalendertag (' + nf0.format(bandHeute(hist, de.gastag).lo) + " bis " + nf0.format(bandHeute(hist, de.gastag).hi) + " %).</p>" : "") +
      '<p class="meta">Einspeicherung ' + nf0.format(de.einspeicherung_gwh) + " GWh/Tag · Ausspeicherung " + nf0.format(de.ausspeicherung_gwh) + " GWh/Tag · Gastag " + esc(de.gastag) + "</p>" +
      spark(de.verlauf.map(function (p) { return [0, p[1]]; }), { label: "Füllstand Deutschland, 30 Tage", minSpan: 5 }) + '<p class="meta">Füllstand der letzten 30 Tage</p>';
    set("cSpeicherDE", h + meta(d, esc(d.quelle || "")));
  }
  function renderSpeicherBB(d) {
    var nd = noData(d, "Gasspeicher"); if (nd) return set("cSpeicherBB", nd);
    var h = errNote(d);
    if (!d.brandenburg || !d.brandenburg.length) h += hint("Keine Brandenburger Speicherdaten vorhanden.");
    else h += d.brandenburg.map(function (s) {
      return '<div class="gauge" style="margin:6px 0"><div>' + gauge(s.fuellstand_prozent, false, s.name) + '</div><div><div class="big">' + nf.format(s.fuellstand_prozent) + ' <span class="unit">%</span></div>' +
        '<div class="num"><strong>' + esc(s.name) + '</strong></div><p class="meta" style="margin-top:2px">' + nf2.format(s.gas_twh) + " von " + nf2.format(s.kapazitaet_twh) + " TWh · Gastag " + esc(s.gastag) + "</p></div></div>" +
        spark((s.verlauf || []).map(function (p) { return [0, p[1]]; }), { label: "Füllstand " + s.name, minSpan: 5 });
    }).join("") + '<p class="meta">In Brandenburg liegt laut GIE-Liste nur dieser Speicher. Weitere Anlagen sind dort nicht gemeldet.</p>';
    set("cSpeicherBB", h + meta(d, esc(d.quelle || "")));
  }

  function reichBlock(r) {
    if (!r) return hint("Keine Berechnung möglich.");
    var fuell = r.netto_7t_gwh <= 0, tage = r.tage_wetter != null ? r.tage_wetter : r.tage_aktuell;
    var h = '<div class="big">' + (fuell ? "füllt sich" : tage != null ? "ca. " + nf0.format(tage) + ' <span class="unit">Tage</span>' : "–") + "</div>" +
      '<p class="meta" style="margin-top:6px">' + (fuell ? "Im Mittel der letzten 7 Tage wird mehr eingespeichert als entnommen (netto +" + nf0.format(-r.netto_7t_gwh) + " GWh/Tag)." :
      "bis der Speicher leer wäre. Bei gleichbleibender Entnahme: " + (r.tage_aktuell != null ? "ca. " + nf0.format(r.tage_aktuell) + " Tage" : "–") + ", mit Wettervorhersage: " + (r.tage_wetter != null ? "ca. " + nf0.format(r.tage_wetter) + " Tage" : "nicht berechenbar") + ".") + "</p>" +
      '<p class="meta">Mittel der letzten 7 Tage: Ausspeicherung ' + nf0.format(r.ausspeicherung_7t_gwh) + " GWh/Tag, Einspeicherung " + nf0.format(r.einspeicherung_7t_gwh) + " GWh/Tag.</p>";
    if (r.ziel) {
      var z = r.ziel, dd = z.marke_ca_datum ? new Date(z.marke_ca_datum + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : null;
      h += '<p style="margin:10px 0 0"><strong>Füllstandsvorgabe ' + z.prozent + ' % zum 1. Februar 2027</strong> (noch ' + z.tage_bis_stichtag + " Tage): " +
        (z.tage_bis_marke === 0 ? "bereits unterschritten." : z.tage_bis_marke != null ? "Bei gleichbleibender Entnahme wäre die " + z.prozent + "-%-Marke etwa am " + dd + " erreicht" + (z.tage_bis_marke < z.tage_bis_stichtag ? ", also vor dem Stichtag." : ", also nach dem Stichtag.") : "Speicher füllen sich derzeit.") + "</p>" +
        '<p class="meta">Im Winter ist die Entnahme meist höher als im Mittel der letzten 7 Tage, die Marke würde dann früher erreicht.</p>';
    }
    if (r.projektion && r.projektion.length > 1) h += spark(r.projektion.map(function (p) { return [0, p[1]]; }), { label: "Voraussichtlicher Füllstand, 14 Tage", min: 0, max: 100 }) +
      '<p class="meta">Voraussichtlicher Füllstand in %, nächste ' + r.projektion.length + " Tage (bis " + esc(r.projektion[r.projektion.length - 1][0]) + "): " + nf.format(r.projektion[r.projektion.length - 1][1]) + " %</p>";
    return h;
  }
  function winterBlock(v) {
    function dat(x) { return new Date(x + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long" }); }
    var n = v.szenarien, nm = n.normal.konstant, kt = n.kalt.konstant, kf = n.kalt.faellt, ml = n.mild.konstant;
    function satz(x, name) {
      if (x.erreicht.leer) return "leer ca. " + dat(x.erreicht.leer);
      var s = "reichen bis Winterende (31. März), Rest ca. " + nf0.format(x.fuellstand_ende) + " %";
      if (x.erreicht["10"]) s += ", unter 10 % ab " + dat(x.erreicht["10"]);
      return s;
    }
    var kopf = nm.erreicht.leer ? "bis ca. " + dat(nm.erreicht.leer) : "bis Winterende";
    var h = '<div class="big">' + kopf + '</div><p style="margin:6px 0 0">im <strong>normalen Winter</strong>' + (nm.erreicht.leer ? "" : ", dann sind sie fast leer (ca. " + nf0.format(nm.fuellstand_ende) + " % am 31. März)") + ".</p>" +
      '<table style="margin-top:10px"><tr><th>Winter</th><th>Speicher</th></tr>' +
      '<tr><td><span style="color:var(--green)">■</span> mild</td><td>' + satz(ml) + "</td></tr>" +
      '<tr><td><span style="color:var(--blue)">■</span> normal</td><td>' + satz(nm) + "</td></tr>" +
      '<tr><td><span style="color:var(--red)">■</span> kalt</td><td>' + satz(kt) + (kf.engpass_tage > 0 ? ". Bei sinkender Ausspeicherleistung ab ca. " + dat(kf.erreicht["30"] || kt.erreicht["30"]) + " unter 30 %, an " + kf.engpass_tage + " Tagen reicht die Leistung nicht für den Bedarf" : "") + "</td></tr></table>" +
      '<p class="meta">Ausgangslage ' + nf.format(v.ausgangslage.fuellstand_prozent) + " % (" + nf.format(v.ausgangslage.gas_twh) + " TWh). Die Entnahme steigt mit der Kälte. Deshalb ist die Dauer deutlich kürzer als bei einer einfachen Rechnung mit der heutigen Entnahme. Typische Abweichung des Modells etwa " + nf0.format(v.rueckrechnung_mittlerer_fehler_pp || 8) + " Prozentpunkte. Verlauf, Szenarien und Annahmen: Kachel „Vorausschau bis Winterende“.</p>";
    return h;
  }
  function renderReich(d, v) {
    var nd = noData(d, "Reichweite");
    if (nd) { set("cReichDE", nd); set("cReichBB", nd); return; }
    if (!d.deutschland && !d.brandenburg) { set("cReichDE", hint(d.hinweis || "Keine Daten.")); set("cReichBB", hint(d.hinweis || "Keine Daten.")); return; }
    var ann = '<p class="hint">' + esc(d.annahmen || "") + " Das ist eine Schätzung, keine Prognose der Versorgungssicherheit.</p>";
    set("cReichDE", errNote(d) + (v && v.szenarien ? winterBlock(v) : reichBlock(d.deutschland) + ann) + meta(d, ""));
    set("cReichBB", errNote(d) + ((d.brandenburg || []).length ? d.brandenburg.map(function (r) { return "<h3>" + esc(r.name) + "</h3>" + reichBlock(r); }).join("") : hint("Keine Brandenburger Speicherdaten.")) + ann + meta(d, ""));
  }

  function renderEuropa(d) {
    var nd = noData(d, "Europa"); if (nd) return set("cEuropa", nd);
    if (!d.laender) return set("cEuropa", errNote(d) + hint(d.hinweis || "Keine Daten."));
    var l = d.laender.slice().sort(function (a, b) { return b.fuellstand_prozent - a.fuellstand_prozent; });
    var h = errNote(d) + l.map(function (c) {
      var de = c.code === "DE", col = c.fuellstand_prozent < 30 ? "var(--red)" : c.fuellstand_prozent < 60 ? "var(--orange)" : "var(--green)";
      return '<div class="row"><span style="' + (de ? "font-weight:700" : "") + '">' + esc(c.name) + '</span><div class="bar"><span style="width:' + Math.min(100, c.fuellstand_prozent) + "%;background:" + col + '"></span></div><span class="val" style="' + (de ? "font-weight:700;color:var(--label)" : "") + '">' + nf.format(c.fuellstand_prozent) + " %</span></div>";
    }).join("");
    set("cEuropa", h + '<p class="meta">Füllstand in % des nutzbaren Speichervolumens, letzter gemeldeter Gastag' + (l[0] ? " " + esc(l[0].gastag) : "") + (d.ohne_daten && d.ohne_daten.length ? ". Ohne Daten: " + esc(d.ohne_daten.join(", ")) : "") + "</p>" + meta(d, esc(d.quelle || "")));
  }
  function renderAnlagen(d) {
    var nd = noData(d, "Anlagen"); if (nd) return set("cAnlagen", nd);
    if (!d.anlagen) return set("cAnlagen", errNote(d) + hint(d.hinweis || "Keine Daten."));
    var rows = d.anlagen.slice(0, 15).map(function (a) {
      var col = a.fuellstand_prozent < 30 ? "var(--red)" : a.fuellstand_prozent < 60 ? "var(--orange)" : "var(--green)";
      return "<tr><td>" + esc(a.name) + '<div class="meta" style="margin:0">' + esc(a.firma) + '</div></td><td class="n">' + nf2.format(a.kapazitaet_twh) + '</td><td style="width:28%"><div class="bar" style="height:8px;background:var(--fill);border-radius:4px;overflow:hidden"><span style="display:block;height:100%;width:' + Math.min(100, a.fuellstand_prozent) + "%;background:" + col + '"></span></div></td><td class="n"><strong>' + nf.format(a.fuellstand_prozent) + " %</strong></td></tr>";
    }).join("");
    set("cAnlagen", errNote(d) + '<table><tr><th>Speicher</th><th class="n">Volumen TWh</th><th></th><th class="n">Füllstand</th></tr>' + rows + "</table>" +
      '<p class="meta">Die 15 größten von ' + d.anlagen.length + " Anlagen mit Daten, sortiert nach nutzbarem Speichervolumen.</p>" + meta(d, esc(d.quelle || "")));
  }

  function renderTtf(d, an) {
    var nd = noData(d, "Erdgaspreis"); if (nd) return set("cTtf", nd);
    if (d.preis == null) return set("cTtf", errNote(d) || hint("Kein Erdgaspreis verfügbar."));
    var up = d.aenderung_prozent >= 0, extra = "";
    if (an && !an.fehler && an.jahre) {
      var r = an.korrelation, txt = r == null ? "nicht berechenbar" : Math.abs(r) < 0.3 ? "kein klarer Zusammenhang" : (r < 0 ? "höhere Preise gingen mit weniger Einspeicherung einher" : "höhere Preise gingen mit mehr Einspeicherung einher");
      extra = '<h3 style="margin-top:12px">Preis und Einspeicherung</h3><p style="margin:0">Der Preis liegt bei ' + nf.format(an.ttf_aktuell) + " €/MWh, das ist höher als an " + an.perzentil_seit_2018 + " % der Tage seit 2018 (Median " + nf.format(an.ttf_median_seit_2018) + " €/MWh), in 30 Tagen " + (an.aenderung_30_tage_prozent >= 0 ? "+" : "") + nf.format(an.aenderung_30_tage_prozent) + " %.</p>" +
        '<table style="margin-top:6px"><tr><th>Sommer (Apr–Okt)</th><th class="n">Ø TTF €/MWh</th><th class="n">Ø Einspeicherung GWh/Tag</th></tr>' + an.jahre.map(function (y) { return "<tr><td>" + y.jahr + '</td><td class="n">' + nf0.format(y.ttf_mittel) + '</td><td class="n">' + nf0.format(y.einspeicherung_mittel_gwh) + "</td></tr>"; }).join("") + "</table>" +
        '<p class="meta">Zusammenhang über ' + an.anzahl_jahre + " Jahre: Korrelation " + (r == null ? "–" : nf2.format(r)) + " (" + txt + "). Bei so wenigen Jahren ist das nur ein Hinweis. Politische Vorgaben, Terminal-Kapazitäten und die Lage nach 2022 spielen mit hinein.</p>";
    }
    set("cTtf", errNote(d) + '<div class="big">' + nf2.format(d.preis) + ' <span class="unit">€/MWh</span></div><p style="margin:4px 0;color:var(--' + (up ? "bad" : "ok") + ')">' + (up ? "▲ " : "▼ ") + nf2.format(Math.abs(d.aenderung_prozent)) + " % zum Vortag</p>" +
      spark((d.verlauf || []).map(function (p) { return [0, p[1]]; }), { label: "TTF, 60 Tage" }) + '<p class="meta">Niederländischer Großhandelspreis (TTF), Leitpreis für Erdgas in Europa. Kursdatum ' + esc(d.datum) + ", verzögert</p>" + extra + meta(d, esc(d.quelle || "")));
  }
  function renderLngTanks(d) {
    var nd = noData(d, "LNG-Tanks"); if (nd) return set("cLngTanks", nd);
    if (!d.terminals && !d.deutschland) return set("cLngTanks", errNote(d) + hint(d.hinweis || "Keine Daten."));
    var de = d.deutschland, h = errNote(d);
    if (de) h += '<div class="big">' + (de.inhalt_gwh != null ? nf0.format(de.inhalt_gwh) : "–") + ' <span class="unit">GWh in den Tanks</span></div><p class="meta" style="margin-top:4px">Ausspeisung ins Gasnetz ' + (de.ausspeisung_gwh != null ? nf0.format(de.ausspeisung_gwh) : "–") + " GWh/Tag (alle Terminals zusammen)</p>";
    if (de && de.verlauf) { var vv = de.verlauf.filter(function (p) { return p[1] != null; }); if (vv.length > 1) h += spark(vv.map(function (p) { return [0, p[1]]; }), { label: "Tankfüllstand LNG, 10 Tage", minSpan: 5 }); }
    var rows = (d.terminals || []).map(function (t) {
      return "<tr><td>" + esc(t.name) + '<div class="meta" style="margin:0">' + esc(t.firma || "") + '</div></td><td class="n">' + (t.inhalt_gwh == null ? "–" : nf0.format(t.inhalt_gwh)) + '</td><td class="n">' + (t.ausspeisung_gwh == null ? "–" : nf0.format(t.ausspeisung_gwh)) + "</td></tr>";
    }).join("");
    set("cLngTanks", h + (rows ? '<table><tr><th>Terminal (schwimmende LNG-Terminals)</th><th class="n">Tankinhalt GWh</th><th class="n">Ausspeisung GWh/Tag</th></tr>' + rows + "</table>" : "") +
      '<p class="meta">Tankinhalt und Ausspeisung der LNG-Terminals, letzter gemeldeter Gastag' + (de && de.gastag ? " " + esc(de.gastag) : "") + ". Einen Prozent-Füllstand melden die Terminals nicht.</p>" + meta(d, esc(d.quelle || "")));
  }

  /* Kälte-Wahrscheinlichkeit der nächsten 2 Wochen (Open-Meteo-Ensemble, gas_vorausschau.json). Felder fehlen evtl. bis zum nächsten Online-Lauf. */
  function kurzDat(s) { var d = new Date(String(s).slice(0, 10) + "T12:00:00"); return isNaN(d) ? "–" : d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }); }
  function kaelteHtml(k) {
    if (!k || !k.wochen || !k.wochen.length) return "";
    var proz = function (x) { return x == null ? "–" : nf0.format(x <= 1 ? x * 100 : x) + " %"; };
    var z = k.wochen.slice(0, 2).map(function (w) {
      return "<li><strong>" + kurzDat(w.von) + "–" + kurzDat(w.bis) + ":</strong> kalt " + proz(w.p_kalt) + ", kälter als normal " + proz(w.p_unter_normal) + (w.median_prognose_c != null ? " (erwartet Ø " + nf.format(w.median_prognose_c) + " °C, normal " + nf.format(w.normal_c) + " °C)" : "") + "</li>";
    }).join("");
    return '<div class="kaelte"><h3>Kälte-Wahrscheinlichkeit, nächste 2 Wochen</h3><ul class="plain">' + z + '</ul><p class="meta">' + esc(k.schwelle_text || "") + ". " + esc(k.hinweis || "") + "</p></div>";
  }
  function winterSatz(v) {
    if (!v || !v.leer_winter) return "";
    return '<p class="hint">Im Vergleich der Wetterjahre: <strong>' + esc(v.leer_winter) + "</strong>" + (v.unter30_winter ? "; " + esc(v.unter30_winter) : "") + ". " + esc(v.winter_hinweis || "Importe werden als gleichbleibend angenommen; der Markt reagiert in Wirklichkeit.") + "</p>";
  }
  function renderVorausschau(d, pv) {
    var nd = noData(d, "Vorausschau"); if (nd) return set("cVorausschau", nd);
    var pvx = "";
    if (pv && pv.eintraege) {
      var es = pv.eintraege.slice(-8).reverse();
      pvx = '<h3 style="margin-top:14px">Wie sich die Prognose verändert hat</h3>' + (es.length < 2 ? '<p class="meta" style="margin-top:0">Die Prognose wird ab jetzt täglich festgehalten, hier erscheint dann der Verlauf.</p>' : '<table><tr><th>Stand</th><th class="n">Füllstand</th><th class="n">1.2. normal</th><th class="n">1.2. kalt</th><th class="n">31.3. normal</th></tr>' + es.map(function (e) { return "<tr><td>" + new Date(e.tag + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + '</td><td class="n">' + nf.format(e.fuellstand) + ' %</td><td class="n">' + nf0.format(e.normal_feb) + ' %</td><td class="n">' + nf0.format(e.kalt_feb) + ' %</td><td class="n">' + nf0.format(e.normal_ende) + " %</td></tr>"; }).join("") + "</table>") + '<p class="meta">Die Berechnung nutzt täglich den neuesten Speicherstand und die neueste Wettervorhersage und passt sich dadurch an.</p>' + (d.gegenprobe && d.gegenprobe.anzahl ? '<p style="margin:6px 0 0"><strong>Gegenprobe mit der Wirklichkeit:</strong> Frühere Vorhersagen lagen im Mittel ' + (d.gegenprobe.bis3 != null ? "nach bis zu 3 Tagen um " + nf.format(d.gegenprobe.bis3) + " Prozentpunkte" : "") + (d.gegenprobe.bis7 != null ? ", bis 7 Tagen um " + nf.format(d.gegenprobe.bis7) : "") + (d.gegenprobe.bis14 != null ? ", bis 14 Tagen um " + nf.format(d.gegenprobe.bis14) : "") + " daneben (" + d.gegenprobe.anzahl + " Vergleiche).</p>" : '<p class="meta">Die Gegenprobe (frühere Vorhersagen gegen den tatsächlichen Verlauf) beginnt mit den täglich gespeicherten Prognosen und füllt sich in den nächsten Tagen.</p>');
    }
    if (!d.szenarien) return set("cVorausschau", errNote(d) + hint(d.hinweis || "Keine Daten."));
    var W = 340, H = 270, L = 28, T0 = 8, B = 22, pw = W - L - 8, ph = H - T0 - B;
    var t0 = new Date("2026-11-10T12:00:00").getTime(), t1 = new Date(d.ziel.datum.slice(0, 4) === "2027" ? "2027-03-31T12:00:00" : "2027-03-31T12:00:00").getTime();
    function X(s) { return L + (new Date(s + "T12:00:00").getTime() - t0) / (t1 - t0) * pw; }
    function Y(v) { return T0 + (100 - v) / 100 * ph; }
    var g = "";
    [0, 25, 50, 75, 100].forEach(function (v) { g += '<line x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="var(--sep)" stroke-width="0.6"/><text x="' + (L - 4) + '" y="' + (Y(v) + 3) + '" text-anchor="end" font-size="8" fill="var(--muted)">' + v + "</text>"; });
    [["2026-12-01", "Dez"], ["2027-01-01", "Jan"], ["2027-02-01", "Feb"], ["2027-03-01", "Mär"]].forEach(function (m) { g += '<line x1="' + X(m[0]) + '" x2="' + X(m[0]) + '" y1="' + T0 + '" y2="' + (T0 + ph) + '" stroke="var(--sep)" stroke-width="0.5"/><text x="' + (X(m[0]) + 2) + '" y="' + (H - 8) + '" font-size="8" fill="var(--muted)">' + m[1] + "</text>"; });
    var zl = d.ziel;
    g += '<line x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(zl.prozent) + '" y2="' + Y(zl.prozent) + '" stroke="var(--red)" stroke-width="0.8" stroke-dasharray="2 3"/><text x="' + (W - 10) + '" y="' + (Y(zl.prozent) - 3) + '" text-anchor="end" font-size="8" fill="var(--red)">Vorgabe ' + zl.prozent + " % am 1.2.</text>";
    function line(v, col, w, dash) { return '<path d="' + v.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" ") + '" fill="none" stroke="' + col + '" stroke-width="' + w + '" stroke-linejoin="round"' + (dash ? ' stroke-dasharray="3 2"' : "") + "/>"; }
    if (d.vorjahr_verlauf && d.vorjahr_verlauf.length) g += line(d.vorjahr_verlauf, "var(--muted)", 1, false);
    var farben = { mild: "var(--green)", normal: "var(--blue)", kalt: "var(--red)" }, namen = { mild: "Milder Winter", normal: "Normaler Winter", kalt: "Kalter Winter" };
    ["mild", "normal", "kalt"].forEach(function (n) { g += line(d.szenarien[n].konstant.verlauf, farben[n], 1.8, false) + line(d.szenarien[n].faellt.verlauf, farben[n], 1.2, true); });
    function dat(s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) : "nicht erreicht"; }
    var rows = ["mild", "normal", "kalt"].map(function (n) {
      var s = d.szenarien[n], a = s.konstant, b = s.faellt;
      return '<tr><td><span style="color:' + farben[n] + '">■</span> ' + namen[n] + '<div class="meta" style="margin:0">' + (n === "normal" ? "Klima wie im Mittel seit 2018" : (s.abweichung_c > 0 ? "+" : "") + nf.format(s.abweichung_c) + " °C zum Mittel") + '</div></td><td class="n"><strong>' + nf0.format(a.fuellstand_ziel_tag) + " %</strong><div class=\"meta\" style=\"margin:0\">mit Leistungsabfall " + nf0.format(b.fuellstand_ziel_tag) + ' %</div></td><td class="n">' + nf0.format(a.fuellstand_ende) + " %</td><td class=\"n\">" + dat(a.erreicht[30]) + "</td><td class=\"n\">" + (b.engpass_tage > 0 ? b.engpass_tage + " Tage" : "–") + "</td></tr>";
    }).join("");
    var al = d.ausgangslage, m = d.modell, rr = (d.rueckrechnung || []).map(function (o) { return "<tr><td>" + esc(o.winter) + '</td><td class="n">' + nf0.format(o.ist_1_feb) + ' %</td><td class="n">' + nf0.format(o.modell_1_feb) + ' %</td><td class="n">' + (o.fehler_1_feb > 0 ? "+" : "") + nf0.format(o.fehler_1_feb) + "</td></tr>"; }).join("");
    var extremBlock = "";
    if (d.extremwinter && d.extremwinter.length && !d.extremwinter[0].fehler) {
      extremBlock = '<h3 style="margin-top:14px">Extremwinter: Was wäre bei Kälte wie damals?</h3><p class="meta" style="margin-top:0">Gerechnet mit den <strong>echten Temperaturen</strong> zweier kalter Winter (Open-Meteo-Archiv) ab Ende der Wettervorhersage. Wind und Strahlung für die Gaskraftwerke sind Durchschnittswerte, weil für diese Jahre keine passenden Daten vorliegen. Die Rechnung nutzt die heutige Heizlast, nicht die von damals.</p><table><tr><th>Winter</th><th class="n">Dez.–Feb. Mittel</th><th class="n">1. Feb.</th><th class="n">31. März</th><th class="n">Fehlmenge</th></tr>' +
        d.extremwinter.map(function (e) {
          var fm = e.fehl_twh > 0.05 ? nf.format(e.fehl_twh) + " TWh" + (e.fehl_erster ? " ab " + dat(e.fehl_erster) : "") + (e.fehl_spitze_gwh ? ", Spitze " + nf0.format(e.fehl_spitze_gwh) + " GWh/Tag" : "") : "keine";
          return "<tr><td>" + esc(e.winter) + '</td><td class="n">' + (e.mittel_djf_c != null ? nf.format(e.mittel_djf_c) + " °C" : "–") + (e.normal_djf_c != null ? '<div class="meta" style="margin:0">normal ' + nf.format(e.normal_djf_c) + " °C</div>" : "") + '</td><td class="n">' + (e.ziel != null ? nf0.format(e.ziel) + " %" : "–") + '</td><td class="n">' + nf0.format(e.ende) + ' %</td><td class="n">' + fm + "</td></tr>";
        }).join("") + '</table><p class="meta">Zum Vergleich: Die Initiative Energien Speichern (INES) rechnet für den Winter 2026/27 beim Kältejahr 2010 mit Fehlmengen von bis zu 6,6 TWh im Monat (Quelle: topagrar, 11.11.2026). Unsere Fehlmengen sind <strong>deutlich größer</strong>. Mögliche Gründe: Die Modellkurve wird hier über den Bereich hinaus verlängert, den die Daten seit 2018 belegen (kältester Winter dort im Mittel 1,6 °C, hier etwa −1 °C), und wir rechnen keine zusätzlichen Importe aus Nachbarspeichern ein, INES schon. Lies die Werte als <strong>Obergrenze eines extremen Falls</strong>, nicht als Erwartung.</p>';
    }
    var oi = d.ohne_importe;
    set("cVorausschau", errNote(d) + kaelteHtml(d.kaelte_wahrscheinlichkeit) + winterSatz(d) +
      "<p style=\"margin:0 0 6px\">Ausgangslage " + esc(al.gastag) + ": <strong>" + nf.format(al.fuellstand_prozent) + " %</strong> (" + nf.format(al.gas_twh) + " TWh). Die Berechnung nutzt die Temperaturvorhersage bis " + esc(al.wetter_bis || "–") + ", danach das mittlere Klima seit 2018.</p>" +
      '<svg viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto" role="img" aria-label="Voraussichtlicher Füllstand Deutschland bis 31. März">' + g + "</svg>" +
      '<p class="meta">Durchgezogen: Ausspeicherleistung bleibt auf dem höchsten beobachteten Niveau. Gestrichelt: Leistung sinkt bei niedrigem Füllstand (Annahme). Grau: tatsächlicher Verlauf im Vorjahr.</p>' +
      '<table><tr><th>Szenario</th><th class="n">Füllstand 1. Feb.</th><th class="n">31. März</th><th class="n">unter 30 % ab</th><th class="n">Engpass</th></tr>' + rows + "</table>" +
      (d.rueckrechnung_mittlerer_fehler_pp != null ? '<p style="margin:8px 0 0"><strong>Einordnung:</strong> Im normalen Winter liegt der Füllstand am 1. Februar nach dieser Rechnung bei ' + nf0.format(d.szenarien.normal.konstant.fuellstand_ziel_tag) + ' %. Berücksichtigt man die typische Abweichung der Rückrechnung von etwa ' + nf0.format(d.rueckrechnung_mittlerer_fehler_pp) + ' Prozentpunkten, ist ein Wert zwischen etwa ' + nf0.format(Math.max(0, d.szenarien.normal.konstant.fuellstand_ziel_tag - d.rueckrechnung_mittlerer_fehler_pp)) + ' und ' + nf0.format(d.szenarien.normal.konstant.fuellstand_ziel_tag + d.rueckrechnung_mittlerer_fehler_pp) + ' % plausibel, die Vorgabe liegt bei ' + d.ziel.prozent + ' %.</p>' : "") + '<p class="meta">Engpass: Tage, an denen der kältebedingte Entnahmebedarf die angenommene Ausspeicherleistung übersteigt. Dieses Gas müsste aus Importen oder anderen Quellen kommen.</p>' +
      '<h3 style="margin-top:14px">Ohne Importe</h3><p style="margin:0">Müssten die Speicher den <strong>gesamten</strong> Verbrauch decken (Durchschnitt ' + nf0.format(oi.jahresverbrauch_twh) + " TWh im Jahr, " + nf2.format(oi.verbrauch_tag_twh) + " TWh am Tag), reichte der Vorrat rechnerisch <strong>" + oi.tage + " Tage</strong>. Das ist eine andere Frage als oben bei der Reichweite, dort geht es nur um den Anteil, den die Speicher heute tatsächlich liefern. Im Winter liegt der Verbrauch über dem Jahresdurchschnitt, die echte Reichweite wäre dann kürzer. Quelle der Jahreszahl: " + esc(oi.quelle || "") + ".</p>" +
      '<h3 style="margin-top:14px">Wie gut ist das Modell?</h3><p class="meta" style="margin-top:0">Entnahme ≈ ' + nf0.format(m.a_gwh) + " + " + nf0.format(m.b_gwh_je_grad) + " GWh je Grad unter " + m.heizgrenze_c + " °C (aus " + m.tage + " Wintertagen seit 2018, Bestimmtheit " + nf2.format(m.r2) + "). Höchste beobachtete Entnahme " + nf0.format(m.leistung_hoch_gwh) + " GWh/Tag, bei 10 bis 20 % Füllstand nur " + (m.leistung_tief_gwh != null ? nf0.format(m.leistung_tief_gwh) : "–") + " GWh/Tag.</p>" +
      '<table><tr><th>Rückrechnung ab 12.11.</th><th class="n">tatsächlich 1.2.</th><th class="n">Modell</th><th class="n">Abweichung</th></tr>' + rr + "</table>" +
      '<p class="meta">Mittlere Abweichung ' + (d.rueckrechnung_mittlerer_fehler_pp != null ? nf.format(d.rueckrechnung_mittlerer_fehler_pp) : "–") + " Prozentpunkte mit den echten Temperaturen der jeweiligen Winter. Die Rückrechnung nutzt dieselben Daten wie die Schätzung und ist deshalb zu optimistisch, und sie prüft nicht die Unsicherheit der Wettervorhersage.</p>" +
      extremBlock + (pvx ? pvx : "") + '<p class="hint">Das ist ein Rechenbeispiel, keine Prognose der Versorgungssicherheit. Annahmen: Einspeicherung bleibt wie im Mittel der letzten 7 Tage; Importe und Verbrauch reagieren nicht auf niedrige Füllstände. Wie stark die Ausspeicherleistung bei niedrigem Füllstand sinkt, lässt sich aus den Daten nicht sicher bestimmen: Die gemeldete technische Leistung bleibt über alle Füllstände gleich, beobachtet wurden unter 20 % Füllstand nur wenige Tage. Die gestrichelte Variante ist deshalb eine Annahme. Die Szenarien Mild und Kalt entsprechen dem wärmsten und kältesten Winterdurchschnitt seit 2018. Einzelne Kältewellen können stärker wirken als ein kalter Durchschnitt.</p>' + meta(d, esc(d.quelle || "")));
  }

  function leerHochgerechnet(verlauf) {
    if (!verlauf || verlauf.length < 9) return null;
    var last = verlauf[verlauf.length - 1], ref = verlauf[verlauf.length - 8];
    var slope = (ref[1] - last[1]) / 14;
    if (slope <= 0.01 || last[1] <= 0) return null;
    var d = new Date(last[0] + "T12:00:00"); d.setDate(d.getDate() + Math.round(last[1] / slope));
    var s = d.toISOString().slice(0, 10);
    return s <= "2027-05-31" ? s : null;
  }
  function renderUeberblick(v, u) {
    state.ueber = [v, u];
    var bb = state.scope === "bb";
    var q = bb ? u : v, ok = q && (bb ? q.gesamt : q.szenarien);
    if (!ok) return set("cUeberblick", noData(q, "Überblick") || hint("Noch keine Prognose verfügbar."));
    var sz = bb ? q.gesamt : q.szenarien, jetzt = bb ? q.gesamt_gas_twh / q.gesamt_kapazitaet_twh * 100 : q.ausgangslage.fuellstand_prozent;
    var W = 340, H = 250, L = 24, T0 = 8, B = 18, pw = W - L - 8, ph = H - T0 - B, t0 = new Date("2026-11-10T12:00:00").getTime(), t1 = new Date("2027-04-30T12:00:00").getTime();
    function X(s) { return L + (new Date(s + "T12:00:00").getTime() - t0) / (t1 - t0) * pw; } function Y(x) { return T0 + (70 - Math.min(70, x)) / 70 * ph; }
    function dat(s) { return new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long" }); }
    var farben = { mild: "var(--green)", normal: "var(--blue)", kalt: "var(--red)" }, namen = { mild: "Mild", normal: "Normal", kalt: "Kalt" };
    var g = '<rect x="' + L + '" y="' + Y(20) + '" width="' + pw + '" height="' + (Y(0) - Y(20)) + '" fill="var(--red)" opacity="0.10"/>';
    [0, 20, 50, 70].forEach(function (x) { g += '<line x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(x) + '" y2="' + Y(x) + '" stroke="' + (x === 20 ? "var(--red)" : "var(--sep)") + '" stroke-width="' + (x === 20 ? 0.9 : 0.6) + '"' + (x === 20 ? ' stroke-dasharray="3 3"' : "") + '/><text x="' + (L - 3) + '" y="' + (Y(x) + 3) + '" text-anchor="end" font-size="8" fill="var(--muted)">' + x + "</text>"; });
    [["2026-12-01", "Dez"], ["2027-01-01", "Jan"], ["2027-02-01", "Feb"], ["2027-03-01", "Mär"], ["2027-04-01", "Apr"]].forEach(function (m) { g += '<text x="' + (X(m[0]) + 1) + '" y="' + (H - 5) + '" font-size="8" fill="var(--muted)">' + m[1] + "</text>"; });
    var an = !bb && v && v.analog && v.analog.band ? v.analog : null;
    if (an) {
      var up = an.band.max.map(function (p, i) { return X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); }), lo = an.band.min.map(function (p) { return X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1); }).reverse();
      g += '<polygon points="' + up.concat(lo).join(" ") + '" fill="var(--blue)" opacity="0.14"/>';
    }
    var sel = state.sel || "normal", rows = "", fruehestes = null, info = "", marks = "";
    ["mild", "normal", "kalt"].forEach(function (k) {
      var s = sz[k].konstant, vl = s.verlauf, er = s.erreicht || {}, hr = leerHochgerechnet(vl);
      var pts = vl.map(function (p) { return [p[0], p[1]]; });
      if (hr && !er.leer) { var lastp = vl[vl.length - 1]; pts = pts.concat([[hr > "2027-04-30" ? "2027-04-30" : hr, hr > "2027-04-30" ? Math.max(0, lastp[1] * (1 - (new Date("2027-04-30") - new Date(lastp[0])) / (new Date(hr) - new Date(lastp[0])))) : 0]]); }
      var pd = pts.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" "), istSel = k === sel;
      var err0 = (v && v.rueckrechnung_mittlerer_fehler_pp) || 8, heuteB = new Date(); heuteB.setHours(12, 0, 0, 0);
      function wb(dstr) { return err0 * Math.min(1, Math.max(0, (new Date(dstr + "T12:00:00") - heuteB) / 86400000) / 82); }
      var spanne20 = null;
      if (istSel) {
        var upB = vl.map(function (p) { return X(p[0]).toFixed(1) + "," + Y(Math.min(100, p[1] + wb(p[0]))).toFixed(1); }), loB = vl.map(function (p) { return X(p[0]).toFixed(1) + "," + Y(Math.max(0, p[1] - wb(p[0]))).toFixed(1); }).reverse();
        g += '<polygon points="' + upB.concat(loB).join(" ") + '" fill="' + farben[k] + '" opacity="0.16"/>';
        var fr = null, sp = null;
        vl.forEach(function (p) { if (fr == null && p[1] - wb(p[0]) < 20) fr = p[0]; if (sp == null && p[1] + wb(p[0]) < 20) sp = p[0]; });
        spanne20 = [fr, sp];
      }
      g += '<path d="' + pd + '" fill="none" stroke="' + farben[k] + '" stroke-width="' + (istSel ? 3 : 1.4) + '" opacity="' + (istSel ? 1 : 0.5) + '"/>' +
        '<path data-k="' + k + '" d="' + pd + '" fill="none" stroke="transparent" stroke-width="14" style="cursor:pointer"><title>' + namen[k] + ': anklicken</title></path>';
      var nullTag = er.leer || hr;
      if (er["20"]) marks += '<circle cx="' + X(er["20"]) + '" cy="' + Y(20) + '" r="' + (istSel ? 4 : 2.4) + '" fill="' + farben[k] + '" stroke="#fff" stroke-width="' + (istSel ? 1.2 : 0) + '"/>';
      if (nullTag) marks += '<circle cx="' + X(nullTag > "2027-04-30" ? "2027-04-30" : nullTag) + '" cy="' + Y(0) + '" r="' + (istSel ? 4 : 2.4) + '" fill="' + (er.leer ? farben[k] : "var(--card)") + '" stroke="' + farben[k] + '" stroke-width="1.4"/>';
      if (istSel) {
        if (er["20"]) marks += '<text x="' + Math.min(X(er["20"]), W - 60) + '" y="' + (Y(20) - 7) + '" font-size="9" font-weight="700" fill="' + farben[k] + '">' + dat(er["20"]) + "</text>";
        if (nullTag) marks += '<text x="' + Math.min(X(nullTag > "2027-04-30" ? "2027-04-30" : nullTag), W - 60) + '" y="' + (Y(0) - 7) + '" font-size="9" font-weight="700" fill="' + farben[k] + '">' + (er.leer ? "" : "ca. ") + dat(nullTag) + "</text>";
        var heuteD = new Date(); heuteD.setHours(12, 0, 0, 0); var tage20 = er["20"] ? Math.round((new Date(er["20"] + "T12:00:00") - heuteD) / 86400000) : null, tage0 = nullTag ? Math.round((new Date(nullTag + "T12:00:00") - heuteD) / 86400000) : null;
        info = '<div class="hint" style="border-left-color:' + farben[k] + ';background:color-mix(in srgb,' + farben[k] + ' 12%, transparent)"><strong>' + namen[k] + "er Winter:</strong> " + (er["20"] ? "20 % am <strong>" + dat(er["20"]) + "</strong> (in " + tage20 + " Tagen)" : "20 % bis 31. März nicht unterschritten") + (spanne20 && spanne20[0] ? " mit Unsicherheit (±" + nf0.format(err0) + " Prozentpunkte) zwischen <strong>" + dat(spanne20[0]) + "</strong> und " + (spanne20[1] ? "<strong>" + dat(spanne20[1]) + "</strong>" : "nach dem 31. März") : "") + "; " + (er.leer ? "leer am <strong>" + dat(er.leer) + "</strong> (in " + tage0 + " Tagen)" : nullTag ? "theoretisch leer ca. <strong>" + dat(nullTag) + "</strong> (hochgerechnet, in " + tage0 + " Tagen)" : "bis Ende Mai nicht leer") + ". Füllstand am 1. Februar " + nf0.format(s.fuellstand_ziel_tag != null ? s.fuellstand_ziel_tag : 0) + " %, am 31. März " + nf0.format(s.fuellstand_ende) + " %.</div>";
      }
      if (er["20"] && (fruehestes == null || er["20"] < fruehestes)) fruehestes = er["20"];
      var leer = er.leer ? "ca. " + dat(er.leer) : hr ? "theoretisch ca. " + dat(hr) : "nicht absehbar, im Frühjahr sinkt der Verbrauch";
      rows += '<tr data-k="' + k + '" style="cursor:pointer;' + (k === sel ? "background:var(--fill)" : "") + '"><td><span style="color:' + farben[k] + '">■</span> ' + namen[k] + '</td><td class="n"><strong>' + (er["20"] ? dat(er["20"]) : "nicht bis 31.3.") + '</strong></td><td class="n">' + leer + (er.leer || !hr ? "" : '<div class="meta" style="margin:0">hochgerechnet</div>') + "</td></tr>";
    });
    var nm = sz.normal.konstant.erreicht || {}, farbe = nm["20"] ? "bad" : "ok";
    var kopf = nm["20"] ? "Kritisch ab " + dat(nm["20"]) : "Bis 31. März nicht unter 20 %";
    set("cUeberblick", '<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><div class="big" style="color:var(--' + farbe + ')">' + kopf + '</div></div><p style="margin:4px 0 0">' + (bb ? "Speicher im Umfeld Brandenburgs" : "Gasspeicher Deutschland") + ": heute <strong>" + nf.format(jetzt) + " %</strong> gefüllt. Im normalen Winter fällt der Füllstand " + (nm["20"] ? "ab " + dat(nm["20"]) + " unter 20 %." : "nicht unter 20 %.") + "</p>" +
      '<div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">' + ["mild", "normal", "kalt"].map(function (k) { return '<button type="button" data-k="' + k + '" aria-pressed="' + (k === sel) + '" style="font:inherit;font-size:14px;padding:5px 12px;border-radius:999px;border:2px solid ' + farben[k] + ";background:" + (k === sel ? farben[k] : "transparent") + ";color:" + (k === sel ? "#fff" : "var(--label)") + ';cursor:pointer">' + namen[k] + "</button>"; }).join("") + '<span class="meta" style="align-self:center;margin:0">Linie oder Knopf antippen</span></div>' +
      '<svg viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;margin-top:6px" role="img" aria-label="Verlauf der Füllstände bis April">' + g + marks + "</svg>" + info +
      '<p class="meta" style="margin-top:0">Roter Bereich: unter 20 % Füllstand (Gasmangellage-Anzeige, eine Annahme, keine amtliche Schwelle). Gefüllte Punkte: 20 % unterschritten (auf der roten Linie) und Speicher leer (unten). Hohle Punkte unten: nur hochgerechnet. Linien nach dem 31. März: Hochrechnung bei gleichbleibendem Tempo.</p>' +
      '<table><tr><th>Winter</th><th class="n">Gasmangellage-Anzeige (unter 20 %)</th><th class="n">Speicher theoretisch erschöpft (0 %)</th></tr>' + rows + "</table>" +
(!bb && v && v.einfaches_modell && v.einfaches_modell.normal ? '<p style="margin:8px 0 0"><strong>Zwei Modelle im Vergleich (normaler Winter):</strong> Das einfache Modell (nur Temperatur) kommt am 1. Februar auf ' + nf0.format(v.einfaches_modell.normal.fuellstand_ziel_tag) + " %" + (v.einfaches_modell.normal.unter20 ? ", unter 20 % ab " + dat(v.einfaches_modell.normal.unter20) : "") + ", das erweiterte (viele Faktoren) auf " + nf0.format(sz.normal.konstant.fuellstand_ziel_tag) + " %" + (nm['20'] ? ", unter 20 % ab " + dat(nm['20']) : "") + ". Liegen beide eng beieinander, ist die Prognose robust, sonst unsicherer.</p>" : "") + (an ? '<p style="margin:8px 0 0"><strong>Wetterläufe der letzten ' + an.anzahl + ' Winter:</strong> Füllstand am 1. Februar ' + nf0.format(an.ziel.min) + " bis " + nf0.format(an.ziel.max) + " % (Mitte " + nf0.format(an.ziel.median) + " %), unter 20 % zwischen dem " + dat(an.unter20.frueh) + " und dem " + dat(an.unter20.spaet) + ", am 31. März zwischen " + nf0.format(an.ende.min) + " und " + nf0.format(an.ende.max) + " % (blaue Fläche im Diagramm).</p>" : "") +       '<p class="meta"><strong>Unterschied:</strong> Unter 20 % wird es kritisch, weil die Entnahmeleistung sinkt und kaum noch Reserve bleibt. „Erschöpft“ heißt, die Speicher wären rechnerisch ganz leer, das ist ein theoretischer Wert ohne Reaktion von Markt, Importen und Politik. Details und Annahmen weiter unten.</p>' + meta(q, ""));
    [].forEach.call(document.querySelectorAll("#cUeberblick [data-k]"), function (el) { el.addEventListener("click", function () { state.sel = el.getAttribute("data-k"); renderUeberblick(state.ueber[0], state.ueber[1]); }); });
  }
  function renderVerstromung(v, w) {
    var nd = noData(v, "Verstromung"); if (nd) return set("cVerstromung", nd);
    var x = v.verstromung;
    if (!x || !x.aktiv) return set("cVerstromung", errNote(v) + hint("Der Einfluss der Gaskraftwerke ist derzeit nicht in der Rechnung: " + ((x && x.grund) || "keine Daten") + "."));
    var vs = x.vorschau || [], rows = vs.slice(0, 10).map(function (p) {
      return "<tr><td>" + new Date(p[0] + "T12:00:00").toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit" }) + '</td><td class="n">' + nf.format(p[1]) + ' km/h</td><td class="n">' + nf0.format(p[2]) + " GWh</td></tr>";
    }).join("");
    var fl = x.flaute, ei = (v.importausfall || []).filter(function (e) { return /Windflaute/.test(e.fall); })[0], nm = v.szenarien.normal.konstant;
    set("cVerstromung", errNote(v) +
      (x.aktuell ? '<div class="big">' + nf0.format(x.aktuell.gas_mw) + ' <span class="unit">MW Strom aus Erdgas (Tagesmittel ' + new Date(x.aktuell.tag + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + ')</span></div><p class="meta" style="margin-top:4px">Das entspricht einem Gaseinsatz von etwa ' + nf0.format(x.aktuell.gas_gwh_tag) + " GWh am Tag (Wirkungsgrad " + nf0.format(x.wirkungsgrad * 100) + " %, Annahme). Im Winter seit 2018 im Mittel " + nf0.format(x.winter.mittel_gwh_gas) + " GWh/Tag, an 5 % der Tage über " + nf0.format(x.winter.p95_gwh_gas) + ", in der windärmsten 14-Tage-Phase " + nf0.format(x.winter.max14_gwh_gas) + " GWh/Tag.</p>" : "") +
      '<h3 style="margin-top:12px">Wie Wetter die Gaskraftwerke steuert</h3><ul class="plain"><li>Kälte: je Grad unter 15 °C etwa +' + nf.format(x.fit_strom.kaelte_gwh_je_grad) + " GWh Strom aus Gas pro Tag.</li><li>Wind: je 1 km/h mehr Wind etwa " + nf.format(x.fit_strom.wind_gwh_je_ms) + " GWh Strom aus Gas pro Tag.</li><li>Sonne: je MJ/m² Einstrahlung etwa " + nf.format(x.fit_strom.strahlung_gwh_je_mj) + " GWh. Erklärte Schwankung (R²): " + nf2.format(x.fit_strom.r2) + ".</li></ul>" +
      (rows ? (x.abweichung_letzte_tage_gwh != null ? '<p class="meta">In den letzten Tagen lag der tatsächliche Gaseinsatz der Kraftwerke um etwa ' + nf0.format(Math.abs(x.abweichung_letzte_tage_gwh)) + " GWh/Tag " + (x.abweichung_letzte_tage_gwh >= 0 ? "über" : "unter") + " der Modellrechnung. Die Vorschau ist darauf angepasst und gleicht sich über drei Wochen an.</p>" : "") + '<h3 style="margin-top:12px">Vorschau nach Wettervorhersage</h3><table><tr><th>Tag</th><th class="n">Wind (Mittel)</th><th class="n">Gas für Strom</th></tr>' + rows + "</table>" : "") +
      '<h3 style="margin-top:12px">Einfluss auf den Speicherfüllstand</h3><p style="margin:0">Die Gaskraftwerke sind im Entnahme-Modell enthalten. Mit ihnen erklärt es ' + nf0.format(x.fit_entnahme.r2_neu * 100) + " % der Schwankung der täglichen Entnahme, ohne nur " + nf0.format(x.fit_entnahme.r2_alt * 100) + " %.</p>" +
      (fl && ei ? '<p style="margin:8px 0 0"><strong>Windflaute (' + esc(fl.zeitraum) + "):</strong> Wären diese 14 Tage windarm und trüb, liefen die Gaskraftwerke im Mittel mit etwa " + nf0.format(fl.zusatz_gwh_tag) + " GWh/Tag mehr. Der Füllstand am 1. Februar läge im normalen Winter bei " + nf0.format(ei.normal.fuellstand_ziel_tag) + " % statt " + nf0.format(nm.fuellstand_ziel_tag) + " %, im kalten Winter bei " + nf0.format(ei.kalt.fuellstand_ziel_tag) + " %.</p>" : "") +
      '<p class="hint">Wichtig: Der statistische Zusammenhang zwischen Gaskraftwerken und Speicherentnahme ist stärker als es die Gasmenge allein erklärt, weil kalte, windarme Tage zugleich mehr Heizbedarf und mehr Gas im Kraftwerk bedeuten. Deshalb rechnet die Windflaute-Variante nur mit dem Mehrverbrauch der Kraftwerke selbst. Wirkungsgrad, Windmittel aus sechs Städten und die Winde der kommenden Wochen sind Näherungen. Wind in km/h.</p>' + meta(v, "SMARD.de (Erdgas-Erzeugung), Open-Meteo (Wetter), eigene Berechnung"));
  }
  function renderFaktoren(r) {
    var v = r[16], bb = state.scope === "bb";
    if (!v || !v.szenarien) return set("cFaktoren", hint("Die Parameter werden gerade berechnet."));
    var wet = r[10] || {}, sp = r[1] && r[1].deutschland, re = r[8] && r[8].deutschland, pi = r[3] || {}, lng = r[2] || {}, ttf = r[19] || {}, st = r[18] || {}, eu = r[11] || {}, hi = r[9] || {}, md = v.modell, x = v.verstromung || {};
    var rowsData = [];
    function add(name, jetzt, wirkung, ampel, quelle) { rowsData.push({ name: name, jetzt: jetzt, wirkung: wirkung, ampel: ampel, quelle: quelle }); }
    // Wetter
    if (wet.tage && wet.deutschland) {
      var i0 = wet.heute_index || 7, nx = wet.deutschland.slice(i0, i0 + 7), pv = wet.deutschland.slice(Math.max(0, i0 - 7), i0);
      function hd(a) { var l = a.filter(function (z) { return z != null; }).map(function (z) { return Math.max(0, 15 - z); }); return l.length ? l.reduce(function (a1, b1) { return a1 + b1; }, 0) / l.length : null; }
      var tn = nx.filter(function (z) { return z != null; }), tm = tn.length ? tn.reduce(function (a1, b1) { return a1 + b1; }, 0) / tn.length : null, hn = hd(nx), hp = hd(pv);
      var mehr = hn != null && hp != null ? (hn - hp) * (md.b_gwh_je_grad || 0) : null;
      add("Temperatur (Vorhersage 7 Tage)", tm == null ? "–" : nf.format(tm) + " °C im Mittel", "Je 1 °C kälter etwa +" + nf0.format(md.b_gwh_je_grad) + " GWh/Tag Entnahme." + (mehr != null ? " Gegenüber den letzten 7 Tagen " + (mehr >= 0 ? "+" : "") + nf0.format(mehr) + " GWh/Tag." : ""), mehr == null ? "" : mehr > 100 ? "bad" : mehr > 0 ? "warn" : "ok", "Open-Meteo");
    }
    // Wind / Gaskraftwerke
    if (x.aktiv) {
      var wnx = (wet.wind || []).slice((wet.heute_index || 7), (wet.heute_index || 7) + 7).filter(function (z) { return z != null; }), wm = wnx.length ? wnx.reduce(function (a1, b1) { return a1 + b1; }, 0) / wnx.length : null;
      add("Wind, Sonne und Gaskraftwerke", (x.aktuell ? nf0.format(x.aktuell.gas_mw) + " MW aus Gas (Tagesmittel)" : "–") + (wm != null ? ", Wind " + nf.format(wm) + " km/h" : ""), "Weniger Wind heißt mehr Gas im Kraftwerk. Eine 14-tägige Flaute im Januar: " + (x.flaute ? "+" + nf0.format(x.flaute.zusatz_gwh_tag) + " GWh/Tag." : "nicht berechnet."), x.flaute && x.flaute.zusatz_gwh_tag > 150 ? "warn" : "", "SMARD, Open-Meteo");
    }
    // Entnahme / Einspeicherung
    if (sp && re) {
      add("Ausspeicherung (7-Tage-Mittel)", nf0.format(re.ausspeicherung_7t_gwh) + " GWh/Tag", "Heute " + nf0.format(sp.ausspeicherung_gwh) + " GWh. Steigt mit der Kälte, begrenzt durch die Ausspeicherleistung (beobachtet höchstens " + nf0.format(md.leistung_hoch_gwh) + " GWh/Tag, bei 10 bis 20 % Füllstand " + (md.leistung_tief_gwh != null ? nf0.format(md.leistung_tief_gwh) : "–") + ").", re.ausspeicherung_7t_gwh > 1500 ? "bad" : re.ausspeicherung_7t_gwh > 900 ? "warn" : "", "GIE AGSI+");
      var dtage = 82, plus100 = 100 * dtage / 1000 / v.ausgangslage.kapazitaet_twh * 100;
      add("Einspeicherung (7-Tage-Mittel)", nf0.format(re.einspeicherung_7t_gwh) + " GWh/Tag", "Je +100 GWh/Tag mehr etwa +" + nf.format(plus100) + " Prozentpunkte Füllstand bis 1. Februar. Im Winter wurden bisher im Mittel höchstens " + (v.einspeicherung && v.einspeicherung.historie ? nf0.format(v.einspeicherung.historie.hoechster_durchschnitt_winter_gwh) : "–") + " GWh/Tag erreicht.", re.einspeicherung_7t_gwh < 80 ? "warn" : "ok", "GIE AGSI+");
    }
    // Importe
    if (pi.summe_netto != null) {
      var ei10 = (v.importausfall || []).filter(function (e) { return /10 %/.test(e.fall); })[0];
      var bnz = r[26] && r[26].netto_pipeline ? r[26] : null;
      add("Importe (Pipeline netto + LNG)", nf0.format(bnz ? bnz.netto_pipeline + (bnz.import_lng || 0) : pi.summe_netto + (lng.summe || 0)) + " GWh/Tag", "Davon Norwegen " + nf0.format(bnz ? (bnz.import_land.Norwegen || 0) : (((pi.gruppen || []).filter(function (g) { return g.name === "Norwegen"; })[0] || {}).netto || 0)) + ", LNG " + nf0.format(bnz ? (bnz.import_lng || 0) : (lng.summe || 0)) + ". " + (ei10 ? "Importe −10 %: Füllstand 1. Februar " + nf0.format(ei10.normal.fuellstand_ziel_tag) + " % statt " + nf0.format(v.szenarien.normal.konstant.fuellstand_ziel_tag) + " %." : ""), "", bnz ? "Bundesnetzagentur, ENTSOG, GIE ALSI" : "ENTSOG, GIE ALSI");
    }
    // Preis
    if (ttf.ttf_aktuell != null) add("Gaspreis (TTF)", nf.format(ttf.ttf_aktuell) + " €/MWh", "Höher als an " + ttf.perzentil_seit_2018 + " % der Tage seit 2018. Hohe Preise verteuern die Einspeicherung und dämpfen den Verbrauch, ein klarer Effekt auf die Einspeicherung ist in den Daten nicht belegt.", ttf.perzentil_seit_2018 > 80 ? "warn" : "", "Yahoo Finance");
    // Störungen
    if (st.anzahl != null) add("Netzausfälle und Wartung", st.anzahl + " Meldungen, " + nf0.format(st.summe_nicht_verfuegbar_gwh) + " GWh/Tag", "Größtenteils Kapazitätsregeln und kleine Wartungen, keine großen Ausfälle gemeldet.", st.summe_nicht_verfuegbar_gwh > 300 ? "warn" : "ok", "ENTSOG");
    // Vorjahre
    if (hi.band && hi.jahre) {
      var cur = hi.jahre[String(hi.aktuelles_jahr)] || [], lastc = cur[cur.length - 1], avg = lastc ? (hi.band[lastc[0] - 1] || [])[3] : null;
      if (lastc && avg != null) add("Füllstand gegenüber den Vorjahren", nf.format(lastc[1]) + " %", "Mittel " + hi.vorjahre[0] + "–" + hi.vorjahre[hi.vorjahre.length - 1] + " zur selben Zeit: " + nf.format(avg) + " %, also " + nf.format(lastc[1] - avg) + " Prozentpunkte.", lastc[1] - avg < -20 ? "bad" : lastc[1] - avg < -8 ? "warn" : "ok", "GIE AGSI+");
    }
    if (eu.laender) { var eud = eu.laender.filter(function (c) { return c.code === "EU"; })[0], ded = eu.laender.filter(function (c) { return c.code === "DE"; })[0]; if (eud && ded) add("Europa", "EU " + nf.format(eud.fuellstand_prozent) + " %", "Deutschland " + nf.format(ded.fuellstand_prozent) + " %, also " + nf.format(ded.fuellstand_prozent - eud.fuellstand_prozent) + " Prozentpunkte zum EU-Schnitt. Niedrige Speicher in Europa verschärfen den Wettbewerb um LNG.", ded.fuellstand_prozent - eud.fuellstand_prozent < -10 ? "warn" : "", "GIE AGSI+"); }
    var ex = r[21] || {};
    if (ex.rhein && ex.rhein.pegel_cm != null) add("Rhein-Pegel (Kaub)", nf0.format(ex.rhein.pegel_cm) + " cm, " + esc(ex.rhein.zustand || ""), "Niedrigwasser erschwert Kohle-Transporte und Kühlung und kann Gaskraftwerke stärker auslasten.", ex.rhein.zustand === "low" ? "warn" : "ok", "Pegelonline");
    if (ex.industrie && ex.industrie.index != null) add("Industrieproduktion", nf.format(ex.industrie.index) + " (" + ex.industrie.monat + ")", "Großverbraucher Industrie, Index 2021 = 100, gegenüber Vorjahr " + (ex.industrie.vorjahr ? nf.format(ex.industrie.index - ex.industrie.vorjahr) + " Punkte" : "–") + ". Nur Anzeige.", "", "Eurostat");
    var wd = new Date(); var tmr = []; for (var q2 = 0; q2 < 7; q2++) { var dd = new Date(wd.getTime() + q2 * 86400000), gt = dd.getDay(); if (gt === 0 || gt === 6) tmr.push(dd.toLocaleDateString("de-DE", { weekday: "short" })); }
    add("Wochenenden und Feiertage", tmr.length ? tmr.join(", ") + " in den nächsten 7 Tagen" : "keine Wochenenden in den nächsten 7 Tagen", ((v.faktoren_modell || []).filter(function (m) { return m.name === "Wochentag und Feiertage"; })[0] || { wirkung: "Industrie und Gewerbe verbrauchen am Wochenende weniger." }).wirkung, "", "Modell");
    add("Verbrauch", nf2.format(v.ohne_importe.verbrauch_tag_twh) + " TWh/Tag im Jahresmittel", "Würden die Speicher alles allein liefern, reichten sie rechnerisch " + v.ohne_importe.tage + " Tage. Im Winter liegt der Verbrauch darüber.", "", "Angabe aus einer Gasspeicher-App");
    add("Unsicherheit der Rechnung", "±" + nf0.format(v.rueckrechnung_mittlerer_fehler_pp || 8) + " Prozentpunkte", "Typische Abweichung der Rückrechnung an acht vergangenen Wintern am 1. Februar.", "", "eigene Rückrechnung");
    var rows = rowsData.map(function (q) {
      var col = q.ampel === "bad" ? "var(--red)" : q.ampel === "warn" ? "var(--orange)" : q.ampel === "ok" ? "var(--green)" : "var(--fill)";
      return '<div class="fk"><span class="dot" style="background:' + col + '"></span><div><strong>' + esc(q.name) + '</strong><div class="fk-j">' + esc(q.jetzt) + '</div></div><div class="fk-w">' + esc(q.wirkung) + '<div class="meta" style="margin:2px 0 0">' + esc(q.quelle) + "</div></div></div>";
    }).join("");
    set("cFaktoren", rows + '<p class="meta">Punkt: grün unauffällig, orange beachten, rot kritisch (einfache Faustregeln dieser Seite, keine amtliche Bewertung). ' + (bb ? "Alle Werte gelten für Deutschland. Für das Brandenburger Umfeld siehe die Kacheln weiter unten. " : "") + "Alle Parameter fließen in die Vorausschau ein, außer Preis, Netzausfälle und Europa, die nur zur Einordnung dienen.</p>");
  }
  function renderModellFaktoren(v, ex) {
    var nd = noData(v, "Modellfaktoren"); if (nd) return set("cModell", nd);
    var fm = v.faktoren_modell || [];
    function pill(st) { var c = st === "eingerechnet" ? "var(--green)" : /nicht|kein/.test(st) ? "var(--muted)" : "var(--orange)"; return '<span style="font-size:12px;font-weight:600;color:#fff;background:' + c + ';padding:2px 8px;border-radius:999px;white-space:nowrap">' + esc(st) + "</span>"; }
    var rows = fm.map(function (f) { return '<div class="fk"><span class="dot" style="background:' + (f.status === "eingerechnet" ? "var(--green)" : "var(--fill)") + '"></span><div><strong>' + esc(f.name) + '</strong><div class="fk-j">' + pill(f.status) + '</div></div><div class="fk-w">' + esc(f.wirkung) + "</div></div>"; }).join("");
    var extra = [];
    if (ex && ex.rhein && ex.rhein.pegel_cm != null) extra.push(["Rhein-Pegel (Kühlwasser, Kohle-Transport)", "nur Anzeige", "Pegel Kaub " + nf0.format(ex.rhein.pegel_cm) + " cm, Zustand „" + esc(ex.rhein.zustand || "–") + "“ (letzte 30 Tage " + nf0.format(ex.rhein.min_30t) + " bis " + nf0.format(ex.rhein.max_30t) + " cm). Niedrigwasser erschwert Kohle-Transporte und Kühlung, was Gaskraftwerke stärker auslasten kann. Der Einfluss ist nicht berechnet, weil der Pegelverlauf nur 30 Tage umfasst."]);
    if (ex && ex.industrie && ex.industrie.index != null) extra.push(["Industrieproduktion", "nur Anzeige", "Index " + nf.format(ex.industrie.index) + " (" + esc(ex.industrie.monat) + ", 2021 = 100)" + (ex.industrie.vorjahr ? ", Vorjahr " + nf.format(ex.industrie.vorjahr) : "") + ". Die Industrie ist ein Großverbraucher. Ein monatlicher Index hilft nicht für Tagesprognosen und ist deshalb nicht im Modell, er zeigt aber, dass die Produktion zuletzt stabil ist."]);
    if (ex && ex.nachbarn_wetter && ex.nachbarn_wetter.length) extra.push(["Wetter in den Nachbarländern", "nur Anzeige", ex.nachbarn_wetter.map(function (n) { return esc(n.land) + " " + nf.format(n.temp_naechste_7) + " °C (zuvor " + nf.format(n.temp_letzte_7) + ")"; }).join(", ") + ". Kälte dort erhöht den Gasbedarf der Nachbarn und den Wettbewerb um LNG. Der Einfluss auf Deutschland ist nicht berechnet."]);
    var nein = [
      ["Wartung norwegischer Anlagen (Gassco)", "nicht verfügbar", "Die Meldungen stehen nicht bei ENTSOG, eine offene Schnittstelle habe ich nicht gefunden."],
      ["LNG-Schiffe und Seeverkehr", "nicht verfügbar", "Dafür gibt es keine freie Datenquelle."],
      ["Stromhandel und -importe", "nicht verfügbar", "Nicht eingebunden, weil ich die passende Datenreihe nicht geprüft habe."],
      ["Preisunterschied Sommer/Winter", "nicht verfügbar", "Es gibt nur den Preis des nächsten Monats, keine offene Terminkurve."],
      ["Politik, Streiks, Verdichterausfälle", "nicht abbildbar", "Sie ändern sich durch Beschlüsse und Einzelereignisse, nicht durch Datenreihen."]
    ];
    var rows2 = extra.concat(nein).map(function (f) { return '<div class="fk"><span class="dot" style="background:var(--fill)"></span><div><strong>' + esc(f[0]) + '</strong><div class="fk-j">' + pill(f[1]) + '</div></div><div class="fk-w">' + f[2] + "</div></div>"; }).join("");
    var fehler = v.rueckrechnung_mittlerer_fehler_pp;
    set("cModell", rows + rows2 + '<p class="hint">Ehrlich eingeordnet: Mit diesen Faktoren erklärt das Modell die tägliche Entnahme besser (' + nf0.format((v.verstromung && v.verstromung.fit_entnahme ? v.verstromung.fit_entnahme.r2_neu : 0) * 100) + " % statt " + nf0.format((v.verstromung && v.verstromung.fit_entnahme ? v.verstromung.fit_entnahme.r2_alt : 0) * 100) + " % der Schwankung). Über mehrere Monate ist es aber nicht genauer: Die mittlere Abweichung am 1. Februar liegt bei " + nf.format(fehler || 0) + " Prozentpunkten (Rückrechnung an acht Wintern, mit denselben Daten wie die Schätzung). Mehr Faktoren bedeuten nicht automatisch eine bessere Prognose. Faktoren mit unplausiblem Vorzeichen habe ich verworfen.</p>" + meta(v, esc(v.quelle || "")));
  }
  function renderAusland(v, pi, an, ex) {
    var nd = noData(v, "Ausland"); if (nd) return set("cAusland", nd);
    var h = "";
    if (pi && pi.gruppen && pi.gruppen[0] && pi.gruppen[0].ausfuhr !== undefined) {
      var ein = pi.summe_einspeisung, aus = pi.gruppen.reduce(function (a1, g) { return a1 + (g.ausfuhr || 0); }, 0), netto = pi.summe_netto, quote = ein ? aus / ein * 100 : 0;
      var top = pi.gruppen.slice().sort(function (a1, b1) { return (b1.ausfuhr || 0) - (a1.ausfuhr || 0); }).slice(0, 4).filter(function (g) { return g.ausfuhr > 5; });
      h += "<h3>Transit: wie viel läuft durch Deutschland weiter?</h3>" + '<div class="big">' + nf0.format(quote) + ' <span class="unit">% der Einspeisung gehen wieder hinaus</span></div>' +
        '<div class="row single" style="margin-top:6px"><div class="bar"><span style="width:' + Math.min(100, quote) + '%"></span></div></div>' +
        '<p class="meta" style="margin-top:4px">Eingespeist ' + nf0.format(ein) + " GWh/Tag, ausgeführt " + nf0.format(aus) + ", bleiben netto " + nf0.format(netto) + " GWh/Tag (" + esc(pi.tag) + "). Größte Ausfuhr: " + top.map(function (g) { return esc(g.name) + " " + nf0.format(g.ausfuhr); }).join(", ") + ". Brauchen die Nachbarn bei Kälte mehr, geht ein größerer Teil des Gases hinaus und weniger bleibt im Land. Welche Gasmoleküle wohin fließen, lässt sich nicht verfolgen, die Quote ist ein Näherungswert.</p>";
    }
    if (an && an.koeff_nachbarn != null) {
      var rows = (an.winter || []).map(function (w) { return "<tr><td>" + esc(w.winter) + '</td><td class="n">' + nf0.format(w.netto_gwh) + '</td><td class="n">' + nf.format(w.hdd_de) + '</td><td class="n">' + nf.format(w.hdd_nachbarn) + "</td></tr>"; }).join("");
      h += '<h3 style="margin-top:14px">Hat Kälte in den Nachbarländern unsere Importe gedrückt?</h3><p style="margin:0">In den Wintern seit 2022/23 (' + an.n + " Tage) ändert sich der Netto-Import (Pipelines und LNG) um <strong>" + nf0.format(an.koeff_nachbarn) + " GWh/Tag</strong> je Heizgradtag mehr in den Nachbarländern (Frankreich, Polen, Niederlande, Österreich, Italien), bei gleichem Wetter in Deutschland. Eine Kältewelle von 5 °C unter normal entspräche etwa <strong>" + nf0.format(an.effekt_kaltwelle_gwh) + " GWh/Tag</strong>, also rund " + nf0.format(Math.abs(an.effekt_kaltwelle_gwh) / (v.importe_ref ? (v.importe_ref.pipeline_netto + v.importe_ref.lng) : 1200) * 100) + " % der Importe.</p>" +
        '<p class="meta">Aussagekraft: Der Zusammenhang ist <strong>' + (an.belegt ? "schwach belegt" : "nicht belegt") + "</strong> (t-Wert " + nf.format(an.t_nachbarn) + ", erklärte Schwankung nur " + nf0.format(an.r2 * 100) + " %). Es stehen nur vier Winter zur Verfügung, weil die Einspeisepunkte vorher anders geführt wurden. Kälte in Deutschland und im Ausland fällt meist zusammen, das macht die Trennung schwer.</p>" +
        (rows ? '<table><tr><th>Winter</th><th class="n">Ø Netto-Import GWh/Tag</th><th class="n">Ø Heizgradtage DE</th><th class="n">Ø Heizgradtage Nachbarn</th></tr>' + rows + "</table>" : "");
    }
    var ek = (v.importausfall || []).filter(function (e) { return /Kältewelle/.test(e.fall); })[0], nm = v.szenarien.normal.konstant;
    if (ek) h += '<h3 style="margin-top:14px">Szenario: Kältewelle im Ausland</h3><p style="margin:0">Fielen 14 Tage im Januar etwa ' + nf0.format(ek.gwh_tag) + " GWh/Tag Importe weg" + (ek.schwach ? " (Größe aus dem schwachen Zusammenhang oben abgeleitet)" : "") + ", läge der Füllstand am 1. Februar im normalen Winter bei <strong>" + nf.format(ek.normal.fuellstand_ziel_tag) + " %</strong> statt " + nf.format(nm.fuellstand_ziel_tag) + " %, im kalten Winter bei " + nf.format(ek.kalt.fuellstand_ziel_tag) + " %. Der Effekt ist klein, weil er nur 14 Tage dauert.</p>";
    if (ex && ex.nachbarn_wetter && ex.nachbarn_wetter.length) h += '<p class="meta">Aktuelle Vorhersage Nachbarländer (nächste 7 Tage, in Klammern die 7 Tage davor): ' + ex.nachbarn_wetter.map(function (n) { return esc(n.land) + " " + nf.format(n.temp_naechste_7) + " °C (" + nf.format(n.temp_letzte_7) + ")"; }).join(", ") + ".</p>";
    h += '<p class="hint">Es gibt keine Regel, dass Nachbarländer bei Knappheit weniger liefern. Der Markt regelt das über den Preis, bei einer echten Notlage greifen EU-Solidaritätsmechanismen. Das lässt sich aus offenen Daten nicht vorhersagen. Hier ist nur abgebildet, wie viel Gas bei Kälte im Ausland rechnerisch nicht in deutschen Speichern ankäme.</p>';
    set("cAusland", errNote(v) + h + meta(an || v, "ENTSOG, Open-Meteo, eigene Berechnung"));
  }
  function renderMassnahmen(m, v) {
    if (!m) return set("cMassnahmen", hint("Keine Daten."));
    function tag(b) { var c = /^belegt/.test(b) ? "var(--green)" : /nicht/.test(b) ? "var(--muted)" : "var(--orange)"; return '<span style="font-size:12px;font-weight:600;color:#fff;background:' + c + ';padding:2px 8px;border-radius:999px;white-space:nowrap">' + esc(b) + "</span>"; }
    function qs(q) { return (q || []).map(function (x) { return '<a href="' + esc(x.u) + '" rel="noopener">' + esc(x.t) + "</a>"; }).join(" · "); }
    var h = '<p class="meta" style="margin-top:0">' + esc(m.hinweis) + "</p><h3>Die drei Stufen des Notfallplans Gas</h3>" + (m.stufen || []).map(function (s, i) {
      return '<div class="fk"><span class="dot" style="background:' + ["var(--green)", "var(--orange)", "var(--red)"][i] + '"></span><div><strong>' + esc(s.name) + '</strong><div class="fk-j">' + tag(s.beleg) + '</div></div><div class="fk-w">' + esc(s.text) + "</div></div>";
    }).join("");
    h += '<h3 style="margin-top:14px">Mechanismen: was ist möglich und was wurde schon genutzt?</h3>' + (m.mechanismen || []).map(function (x) {
      return '<div class="fk"><span class="dot" style="background:var(--fill)"></span><div><strong>' + esc(x.titel) + '</strong><div class="fk-j">' + tag(x.beleg) + '</div></div><div class="fk-w">' + esc(x.text) + (x.quellen && x.quellen.length ? '<div class="meta" style="margin:4px 0 0">Quellen: ' + qs(x.quellen) + "</div>" : "") + "</div></div>";
    }).join("");
    h += '<h3 style="margin-top:14px">Was Sparen 2022/23 gebracht hat</h3><ul class="plain">' + (m.erfahrung || []).map(function (e) { return "<li><strong>" + esc(e.wert) + "</strong> " + esc(e.text) + ' <span class="meta">(<a href="' + esc(e.quelle.u) + '" rel="noopener">' + esc(e.quelle.t) + "</a>)</span></li>"; }).join("") + "</ul>";
    if (v && v.sparen) {
      var nm = v.szenarien.normal.konstant, kk = v.szenarien.kalt.faellt, rows = v.sparen.map(function (e) {
        function z(x) { return nf0.format(x.fuellstand_ziel_tag) + " % (31. März " + nf0.format(x.fuellstand_ende) + " %)" + (x.fehl_twh > 0 ? ", Fehlmenge " + nf.format(x.fehl_twh) + " TWh" : ""); }
        return "<tr><td>" + esc(e.fall) + '<div class="meta" style="margin:0">' + nf0.format(e.gwh_tag) + ' GWh/Tag weniger</div></td><td class="n">' + z(e.normal) + '</td><td class="n">' + z(e.kalt) + "</td></tr>";
      }).join("");
      var spitze = kk.fehl_spitze_gwh, e22 = v.sparen[v.sparen.length - 1];
      h += '<h3 style="margin-top:14px">Was würde Sparen für die Speicher bedeuten? (Rechnung)</h3><table><tr><th>Sparen ab sofort bis 31. März</th><th class="n">Normaler Winter: Füllstand 1. Feb.</th><th class="n">Kalter Winter: Füllstand 1. Feb.</th></tr><tr><td>ohne Sparen</td><td class="n">' + nf0.format(nm.fuellstand_ziel_tag) + " % (31. März " + nf0.format(nm.fuellstand_ende) + ' %)</td><td class="n">' + nf0.format(kk.fuellstand_ziel_tag) + " % (31. März " + nf0.format(kk.fuellstand_ende) + " %)" + (kk.fehl_twh > 0 ? ", Fehlmenge " + nf.format(kk.fehl_twh) + " TWh" : "") + "</td></tr>" + rows + "</table>" +
        '<p class="meta">Das Jahresmittel des Verbrauchs (' + nf0.format(v.ohne_importe.jahresverbrauch_twh) + " TWh, Angabe aus einer Gasspeicher-App) dient als Bezug. Sparen wie 2022 wären rund " + nf0.format(e22.gwh_tag) + " GWh/Tag" + (spitze ? ", die Spitzen-Fehlmenge im kalten Winter liegt bei " + nf0.format(spitze) + " GWh/Tag" : "") + ". Im Winter liegt der Verbrauch über dem Jahresmittel, 2022 kam das Sparen zudem aus hohen Preisen und Appellen, ob dasselbe Niveau heute erreichbar wäre, ist offen.</p>";
    }
    h += '<p class="hint">Einordnung: Die Bundesnetzagentur sieht die Versorgungslage derzeit als stabil. Diese Kachel beschreibt Möglichkeiten und frühere Erfahrungen, sie ist keine Prognose, dass solche Maßnahmen nötig werden, und keine Rechtsberatung.</p>';
    set("cMassnahmen", h + '<p class="meta">Stand der Zusammenstellung: 12.11.2026 · Quellen siehe oben.</p>');
  }
  function renderPruefung(m) {
    if (!m || !m.geprueft) return set("cPruefung", '<p style="margin:0">' + esc((m && m.hinweis) || "Noch keine Prüfung.") + '</p><p class="meta">Die Prüfung vergleicht die Prognose der Woche mit dem tatsächlichen Füllstand und passt das Modell an, wenn die Abweichung es nahelegt.</p>');
    var gp = m.gegenprobe || {}, h = '<p style="margin:0">Geprüft am <strong>' + new Date(m.geprueft + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) + "</strong>. " + esc(m.kurz || "") + "</p>";
    if (gp.bis7 != null || gp.bis3 != null) h += '<p class="meta" style="margin-top:6px">Abweichung der früheren Vorhersagen vom tatsächlichen Füllstand: ' + (gp.bis3 != null ? "bis 3 Tage " + nf.format(gp.bis3) + " Prozentpunkte" : "") + (gp.bis7 != null ? ", bis 7 Tage " + nf.format(gp.bis7) : "") + (gp.bis14 != null ? ", bis 14 Tage " + nf.format(gp.bis14) : "") + (m.richtung ? ". Tendenz: " + esc(m.richtung) : "") + ".</p>";
    if (m.aenderungen && m.aenderungen.length) h += '<h3 style="margin-top:10px">Was angepasst wurde</h3><ul class="plain">' + m.aenderungen.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
    if (m.technik) h += '<p class="meta">' + esc(m.technik) + "</p>";
    set("cPruefung", h + (m.naechste ? '<p class="meta">Nächste Prüfung: ' + esc(m.naechste) + "</p>" : ""));
  }
  function renderPreise(p) {
    var nd = noData(p, "Verbraucherpreise"); if (nd) return set("cPreise", nd);
    if (!p.reihe) return set("cPreise", errNote(p) + hint("Keine Daten."));
    var W = 340, H = 150, L = 28, T0 = 8, B = 16, pw = W - L - 8, ph = H - T0 - B, ms = p.reihe.map(function (r) { return r.m; }), n = ms.length;
    function X(i) { return L + i / (n - 1) * pw; }
    function panel(key, farbe, label, unitFmt) {
      var pts = p.reihe.map(function (r, i) { return r[key] != null ? [i, r[key]] : null; }).filter(Boolean);
      if (pts.length < 2) return "";
      var mx = Math.max.apply(null, pts.map(function (q) { return q[1]; })), mn = Math.min(0, Math.min.apply(null, pts.map(function (q) { return q[1]; })));
      function Y(v) { return T0 + (mx - v) / (mx - mn) * ph; }
      var d = pts.map(function (q, i) { return (i ? "L" : "M") + X(q[0]).toFixed(1) + " " + Y(q[1]).toFixed(1); }).join(" ");
      var top = pts.reduce(function (a1, b1) { return b1[1] > a1[1] ? b1 : a1; });
      var g = '<line x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(0) + '" y2="' + Y(0) + '" stroke="var(--sep)" stroke-width="0.6"/><text x="' + (L - 3) + '" y="' + (Y(mx) + 3) + '" text-anchor="end" font-size="8" fill="var(--muted)">' + unitFmt(mx) + '</text><text x="' + (L - 3) + '" y="' + (Y(0) + 3) + '" text-anchor="end" font-size="8" fill="var(--muted)">0</text>';
      [2019, 2021, 2023, 2025].forEach(function (y) { var i = ms.indexOf(y + "-01"); if (i >= 0) g += '<text x="' + X(i) + '" y="' + (H - 3) + '" font-size="8" fill="var(--muted)">' + y + "</text>"; });
      g += '<path d="' + d + '" fill="none" stroke="' + farbe + '" stroke-width="1.8"/><circle cx="' + X(top[0]) + '" cy="' + Y(top[1]) + '" r="3" fill="' + farbe + '"/><text x="' + Math.min(X(top[0]) + 4, W - 70) + '" y="' + (Y(top[1]) + 3) + '" font-size="8" font-weight="700" fill="' + farbe + '">' + unitFmt(top[1]) + " (" + ms[top[0]] + ")</text>";
      return '<p class="meta" style="margin:10px 0 0"><strong>' + label + '</strong></p><svg viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto" role="img" aria-label="' + label + '">' + g + "</svg>";
    }
    var kor = p.korrelation || {}, ko = (kor.nahrung || []).map(function (r) { return "<tr><td>" + r[0] + ' Monate</td><td class="n">' + (r[1] == null ? "–" : nf2.format(r[1])) + '</td><td class="n">' + (((kor.gesamt || []).filter(function (z) { return z[0] === r[0]; })[0] || [])[1] != null ? nf2.format((kor.gesamt.filter(function (z) { return z[0] === r[0]; })[0] || [])[1]) : "–") + "</td></tr>"; }).join("");
    var an = p.analog || {}, ep = p.episode || {};
    var h = '<div class="big">' + nf0.format(p.ttf_aktuell) + ' <span class="unit">€/MWh Gaspreis' + (p.ttf_yoy != null ? ", " + (p.ttf_yoy >= 0 ? "+" : "") + nf0.format(p.ttf_yoy) + " % zum Vorjahresmonat" : "") + '</span></div><p class="meta" style="margin-top:4px">Letzte Verbraucherpreis-Werte (Eurostat, Deutschland, ' + esc(p.letzter_monat) + "): Lebensmittel " + nf.format(p.aktuell.nahrung) + " %, Gesamt " + nf.format(p.aktuell.gesamt) + " %, Energie " + nf.format(p.aktuell.energie) + " % Jahresrate. <strong>Die Daten reichen nur bis " + esc(p.letzter_monat) + ", die Wirkung des heutigen Gaspreises ist darin noch nicht zu sehen.</strong></p>";
    h += panel("ttf", "var(--blue)", "Gaspreis TTF, Monatsmittel (€/MWh)", function (v) { return nf0.format(v); }) + panel("nahrung", "var(--orange)", "Lebensmittelpreise, Jahresrate (%)", function (v) { return nf.format(v) + " %"; });
    if (ep.ttf_spitze_monat) h += '<p style="margin:10px 0 0"><strong>Die Episode 2022/23:</strong> Der Gaspreis erreichte im ' + esc(ep.ttf_spitze_monat) + " sein Monatsmittel von " + nf0.format(ep.ttf_spitze) + " €/MWh, die Lebensmittelinflation erreichte im " + esc(ep.nahrung_spitze_monat) + " mit " + nf.format(ep.nahrung_spitze) + " % ihren Höhepunkt, " + ep.verzug_monate + " Monate später.</p>";
    h += '<h3 style="margin-top:12px">Zusammenhang mit Verzögerung</h3><table><tr><th>Gaspreis-Änderung vor …</th><th class="n">Lebensmittelpreise</th><th class="n">Gesamtpreise</th></tr>' + ko + '</table><p class="meta">Korrelation zwischen der Gaspreis-Jahresänderung und der Jahresrate. Gleichzeitig kaum ein Zusammenhang, nach 9 bis 12 Monaten stark. Wegen der Trägheit von Jahresraten und weil es faktisch nur eine große Episode gibt, überschätzt das den Zusammenhang.</p>';
    if (an.anzahl) {
      function z(k) { return an["k" + k] ? (an["k" + k].median >= 0 ? "+" : "") + nf.format(an["k" + k].median) + " Prozentpunkte (" + nf.format(an["k" + k].min) + " bis " + (an["k" + k].max >= 0 ? "+" : "") + nf.format(an["k" + k].max) + ")" : "–"; }
      h += '<h3 style="margin-top:12px">Was passierte nach ähnlichen Gaspreis-Anstiegen?</h3><p style="margin:0">Es gibt in den Daten seit 2018 nur <strong>' + an.anzahl + " Monate</strong> mit einem Gaspreis-Anstieg wie heute (" + an.monate.map(function (m) { return esc(m); }).join(", ") + "). Die Lebensmittelinflation änderte sich danach nach 6 Monaten um " + z(6) + ", nach 9 Monaten um " + z(9) + ", nach 12 Monaten um " + z(12) + ". Das ist eine Spanne aus sehr wenigen Fällen, keine Prognose.</p>";
    }
    h += '<h3 style="margin-top:12px">Wie ein Gasmangel auf den Warenkorb wirken könnte (Überlegungen, nicht aus den Daten)</h3><table><tr><th>Fall</th><th>mögliche Wege zum Einkaufswagen</th></tr>' +
      '<tr><td>Gaspreis bleibt hoch</td><td>Teurere Energie bei Erzeugern und Verarbeitern (Backwaren, Molkereien, Zucker), Dünger und Verpackung. Die Weitergabe dauert nach der Erfahrung 2022/23 etwa 6 bis 12 Monate.</td></tr>' +
      '<tr><td>Gasmangellage ohne Abschaltungen</td><td>Wie oben, zusätzlich Preisaufschläge durch Unsicherheit. Haushalte zahlen die Gasrechnung mit Verzug, je nach Vertrag.</td></tr>' +
      '<tr><td>Abschaltung energieintensiver Industrie</td><td>Ausfälle bei Düngemitteln, Glas, Papier, Chemie, Metallverpackung und Lebensmittelverarbeitung können Angebot und Preise treffen. Die Größe lässt sich aus offenen Daten nicht schätzen.</td></tr></table>' +
      '<p class="hint">Das ist <strong>keine Prognose</strong> der Verbraucherpreise. Es gibt in den Daten nur eine große Gaspreis-Episode (2021 bis 2023), in der gleichzeitig Krieg, Getreide, Dünger, Löhne und Lieferketten wirkten. Der Anteil des Gases lässt sich nicht herauslösen. Einen offiziellen „Standard-Einkaufswagen einer Familie“ gibt es nicht, ich nutze den europäischen Index für Nahrungsmittel und den Gesamtindex. Die Spalte „mögliche Wege“ stammt aus meinem Wissen und ist nicht geprüft.</p>';
    set("cPreise", errNote(p) + h + meta(p, esc(p.quelle || "")));
  }
  function renderEinsp(d) {
    var nd = noData(d, "Einspeicherung"); if (nd) return set("cEinsp", nd);
    var e = d.einspeicherung;
    if (!e) return set("cEinsp", errNote(d) + hint("Die Berechnung wird gerade aktualisiert."));
    var hi = e.historie, n = e.szenarien, namen = { mild: "Milder Winter", normal: "Normaler Winter", kalt: "Kalter Winter" }, farben = { mild: "var(--green)", normal: "var(--blue)", kalt: "var(--red)" };
    function zelle(p) {
      if (!p || p.noetig_gwh == null) return "nicht erreichbar";
      if (p.noetig_gwh === 0) return "nicht nötig";
      return "<strong>" + nf0.format(p.noetig_gwh) + "</strong> GWh/Tag<div class=\"meta\" style=\"margin:0\">+" + nf0.format(p.zusatz_gwh) + (p.faktor ? " (" + nf.format(p.faktor) + "-fach)" : "") + "</div>";
    }
    var rows = ["mild", "normal", "kalt"].map(function (k) {
      return '<tr><td><span style="color:' + farben[k] + '">■</span> ' + namen[k] + '</td><td class="n">' + zelle(n[k].nicht_leer) + '</td><td class="n">' + zelle(n[k].vorgabe_1_feb) + "</td></tr>";
    }).join("");
    function urteil(p) {
      if (!p || p.noetig_gwh == null) return "wäre mit der angenommenen Rechnung nicht erreichbar";
      if (p.noetig_gwh === 0) return "ist ohne zusätzliche Einspeicherung erreicht";
      if (hi.hoechster_durchschnitt_winter_gwh != null && p.noetig_gwh <= hi.hoechster_durchschnitt_winter_gwh) return "läge im Rahmen dessen, was in einem Winter seit 2018 im Durchschnitt erreicht wurde";
      if (p.noetig_gwh <= hi.hoechster_durchschnitt_beliebig_gwh) return "läge nur auf dem Niveau der besten Sommer-Einspeicherung, im Winter wurde das im Durchschnitt noch nie erreicht";
      return "läge über allem, was seit 2018 im Durchschnitt über einen so langen Zeitraum erreicht wurde";
    }
    var nn = n.normal;
    function dat(s) { return new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }); }
    var wr = (hi.winter || []).map(function (w) { return "<tr><td>" + esc(w.winter) + '</td><td class="n">' + (w.temp_c == null ? "–" : nf.format(w.temp_c)) + ' °C</td><td class="n">' + nf0.format(w.entnahme_gwh) + '</td><td class="n">' + nf0.format(w.einspeicherung_gwh) + '</td><td class="n">' + nf0.format(w.start) + " → " + nf0.format(w.ende) + " %</td></tr>"; }).join("");
    set("cEinsp", errNote(d) +
      '<p style="margin:0">Im Mittel der letzten 7 Tage werden <strong>' + nf0.format(e.jetzt_gwh) + " GWh/Tag</strong> eingespeichert. Wie viel müsste es bis 31. März im Durchschnitt sein, damit die Speicher nicht leerlaufen?</p>" +
      '<table style="margin-top:8px"><tr><th>Szenario</th><th class="n">am 31. März mindestens ' + nf0.format(e.mindest_ende_prozent) + ' % voll</th><th class="n">' + d.ziel.prozent + " % am 1. Februar (Vorgabe)</th></tr>" + rows + "</table>" +
      '<p style="margin:10px 0 0"><strong>Ist das realistisch?</strong> Im normalen Winter ' + urteil(nn.nicht_leer) + " (Ziel: nicht unter " + nf0.format(e.mindest_ende_prozent) + " %). Für die Vorgabe " + d.ziel.prozent + " % am 1. Februar " + urteil(nn.vorgabe_1_feb) + ".</p>" +
      '<ul class="plain"><li>Höchste Einspeicherung an einem Wintertag seit 2018: ' + nf0.format(hi.tagesmax_winter_gwh) + " GWh (95 % der Wintertage lagen unter " + nf0.format(hi.tages_p95_winter_gwh) + " GWh).</li>" +
      "<li>Höchster Winterdurchschnitt (12.11. bis 31.3.): " + nf0.format(hi.hoechster_durchschnitt_winter_gwh) + " GWh/Tag.</li>" +
      "<li>Höchster Durchschnitt über " + hi.laenge_tage + " Tage zu irgendeiner Jahreszeit: " + nf0.format(hi.hoechster_durchschnitt_beliebig_gwh) + " GWh/Tag (" + dat(hi.hoechster_durchschnitt_von) + " bis " + dat(hi.hoechster_durchschnitt_bis) + ").</li>" +
      (e.einspeicherleistung_gemeldet_gwh ? "<li>Von den Betreibern gemeldete technische Einspeicherleistung: " + nf0.format(e.einspeicherleistung_gemeldet_gwh) + " GWh/Tag. Das ist die Obergrenze der Anlagen, nicht der Gasmenge, die verfügbar ist.</li>" : "") +
      (e.importe_gwh ? "<li>Zum Vergleich: Netto-Importe über Pipelines und LNG zusammen derzeit etwa " + nf0.format(e.importe_gwh) + " GWh/Tag. Eine Mehr-Einspeicherung von " + nf0.format(nn.nicht_leer.zusatz_gwh || 0) + " GWh/Tag entspräche " + nf0.format(e.importe_gwh ? (nn.nicht_leer.zusatz_gwh || 0) / e.importe_gwh * 100 : 0) + " % davon.</li>" : "") + "</ul>" +
      '<h3 style="margin-top:14px">Die letzten Winter im Vergleich (12.11. bis 31.3.)</h3><table><tr><th>Winter</th><th class="n">Ø Temperatur</th><th class="n">Ø Entnahme GWh/Tag</th><th class="n">Ø Einspeicherung GWh/Tag</th><th class="n">Füllstand Start → Ende</th></tr>' + wr + "</table>" +
      '<p class="hint">Mehr Einspeicherung heißt mehr Gas im Land: aus zusätzlichen Importen und LNG oder aus geringerem Verbrauch. Jede eingesparte Gasmenge wirkt wie eine zusätzlich eingespeicherte. Die Rechnung nimmt eine gleichbleibende Einspeicherung an und gilt wie die Vorausschau mit einer Unsicherheit von etwa ' + nf0.format(d.rueckrechnung_mittlerer_fehler_pp || 8) + " Prozentpunkten. Ob die Mengen am Markt beschaffbar wären, hängt von Preisen, Terminal-Kapazitäten und Lieferverträgen ab und ist hier nicht berechnet.</p>" + meta(d, esc(d.quelle || "")));
  }

  function renderUmfeldVor(v, u) {
    var nd = noData(v, "Vorausschau Umfeld"); if (nd) return set("cUmfeldVor", nd);
    if (!v.anlagen) return set("cUmfeldVor", errNote(v) + hint(v.hinweis || "Keine Daten."));
    function dat(s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) : "nicht bis 31.3."; }
    var farben = { mild: "var(--green)", normal: "var(--blue)", kalt: "var(--red)" }, namen = { mild: "Milder Winter", normal: "Normaler Winter", kalt: "Kalter Winter" };
    var W = 340, H = 150, L = 28, T0 = 8, B = 20, pw = W - L - 8, ph = H - T0 - B, t0 = new Date("2026-11-10T12:00:00").getTime(), t1 = new Date("2027-03-31T12:00:00").getTime();
    function X(s) { return L + (new Date(s + "T12:00:00").getTime() - t0) / (t1 - t0) * pw; } function Y(x) { return T0 + (100 - x) / 100 * ph; }
    var g = "";
    [0, 25, 50, 75, 100].forEach(function (x) { g += '<line x1="' + L + '" x2="' + (W - 8) + '" y1="' + Y(x) + '" y2="' + Y(x) + '" stroke="var(--sep)" stroke-width="0.6"/><text x="' + (L - 4) + '" y="' + (Y(x) + 3) + '" text-anchor="end" font-size="8" fill="var(--muted)">' + x + "</text>"; });
    [["2026-12-01", "Dez"], ["2027-01-01", "Jan"], ["2027-02-01", "Feb"], ["2027-03-01", "Mär"]].forEach(function (m) { g += '<text x="' + (X(m[0]) + 2) + '" y="' + (H - 6) + '" font-size="8" fill="var(--muted)">' + m[1] + "</text>"; });
    function line(a, col, w, dash) { return '<path d="' + a.map(function (p, i) { return (i ? "L" : "M") + X(p[0]).toFixed(1) + " " + Y(p[1]).toFixed(1); }).join(" ") + '" fill="none" stroke="' + col + '" stroke-width="' + w + '" stroke-linejoin="round"' + (dash ? ' stroke-dasharray="3 2"' : "") + "/>"; }
    ["mild", "normal", "kalt"].forEach(function (k) { g += line(v.gesamt[k].konstant.verlauf, farben[k], 1.8, false) + line(v.gesamt[k].faellt.verlauf, farben[k], 1.2, true); });
    var rows = ["mild", "normal", "kalt"].map(function (k) {
      var a = v.gesamt[k].konstant, b = v.gesamt[k].faellt;
      return '<tr><td><span style="color:' + farben[k] + '">■</span> ' + namen[k] + '</td><td class="n">' + nf0.format(a.fuellstand_ziel_tag) + ' %<div class="meta" style="margin:0">mit Leistungsabfall ' + nf0.format(b.fuellstand_ziel_tag) + ' %</div></td><td class="n">' + nf0.format(a.fuellstand_ende) + ' %</td><td class="n">' + dat(a.erreicht["30"]) + '</td><td class="n">' + dat(a.erreicht["10"]) + "</td></tr>";
    }).join("");
    var fr = v.anlagen.map(function (a) {
      var n = a.szenarien.normal, kk = a.szenarien.kalt.faellt;
      return "<tr><td>" + esc(a.name) + '<div class="meta" style="margin:0">' + esc(a.region) + (a.hinweise && a.hinweise.length ? " · " + esc(a.hinweise.join("; ")) : "") + '</div></td><td class="n">' + nf0.format(a.fuellstand_prozent) + ' %</td><td class="n">' + nf0.format(a.hoechste_entnahme_gwh) + " / " + (a.ausspeicherleistung_gemeldet_gwh ? nf0.format(a.ausspeicherleistung_gemeldet_gwh) : "–") + '</td><td class="n">' + dat(n.konstant.erreicht["30"]) + '</td><td class="n">' + dat(n.konstant.erreicht["10"]) + '</td><td class="n">' + (kk.erster_engpass ? dat(kk.erster_engpass) : "kein Engpass") + "</td></tr>";
    }).join("");
    var gp = ((u && u.grenzpunkte) || []).map(function (p) {
      return "<tr><td>" + esc(p.name) + '</td><td class="n">' + p.tage.map(function (t) { return nf0.format(t[1]) + "/" + nf0.format(t[2]); }).join(" · ") + "</td></tr>";
    }).join("");
    set("cUmfeldVor", errNote(v) +
      '<p style="margin:0 0 6px">Die fünf Speicher im Umfeld Brandenburgs zusammen: heute <strong>' + nf.format(v.gesamt_gas_twh / v.gesamt_kapazitaet_twh * 100) + " %</strong> (" + nf.format(v.gesamt_gas_twh) + " von " + nf.format(v.gesamt_kapazitaet_twh) + " TWh). Jeder Speicher wird mit seiner eigenen Entnahme seit 2018 gerechnet.</p>" +
      '<svg viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto" role="img" aria-label="Voraussichtlicher Füllstand im Umfeld Brandenburgs bis 31. März">' + g + "</svg>" +
      '<p class="meta">Durchgezogen: Leistung bleibt auf dem höchsten beobachteten Niveau. Gestrichelt: Leistung sinkt bei niedrigem Füllstand (Annahme).</p>' +
      '<table><tr><th>Szenario</th><th class="n">1. Februar</th><th class="n">31. März</th><th class="n">unter 30 % ab</th><th class="n">unter 10 % ab</th></tr>' + rows + "</table>" +
      '<h3 style="margin-top:14px">Die einzelnen Speicher im normalen Winter</h3><table><tr><th>Speicher</th><th class="n">heute</th><th class="n">Höchstentnahme / gemeldete Leistung (GWh/Tag)</th><th class="n">unter 30 % ab</th><th class="n">unter 10 % ab</th><th class="n">Engpass ab (kalt, Leistungsabfall)</th></tr>' + fr + "</table>" +
      '<p class="meta">„Engpass“ bedeutet: Der kältebedingte Entnahmebedarf des Speichers liegt über seiner angenommenen Ausspeicherleistung bei diesem Füllstand.</p>' +
      (gp ? '<h3 style="margin-top:14px">Gaszufluss aus Polen (Grenzpunkte in Brandenburg), letzte Tage</h3><table><tr><th>Punkt</th><th class="n">Einspeisung/Ausfuhr GWh/Tag</th></tr>' + gp + "</table>" : "") +
      '<p class="meta"><strong>Größenordnung (Schätzung):</strong> Brandenburg hat etwa 3 % der Einwohner Deutschlands (Schätzwert aus meinem Wissen). Bei einem anteiligen Verbrauch von etwa ' + nf0.format(0.03 * (v && v.ohne_importe ? v.ohne_importe.verbrauch_tag_twh * 1000 : 2477)) + " GWh/Tag entsprächen die " + nf.format(v.gesamt_gas_twh) + " TWh im Umfeld rechnerisch rund " + nf0.format(v.gesamt_gas_twh * 1000 / (0.03 * 2477)) + " Tagen Brandenburger Verbrauch. Das ist nur eine Rechengröße, weil die Speicher das ganze Verbundnetz bedienen und Brandenburgs echter Bedarf nicht veröffentlicht wird.</p>" + '<p class="hint">Das ist die Sicht der Speicher. Der Gasbedarf und die Netzlage in Brandenburg selbst habe ich nicht als offene Daten gefunden, die Versorgung läuft über das Verbundnetz, auch aus Speichern in den Nachbarländern und über Pipelines. „Kritisch“ heißt hier nur: niedriger Füllstand oder Entnahmebedarf über der Höchstleistung, nicht dass die Versorgung vor Ort ausfällt. Die Unsicherheit ist größer als bei der Deutschland-Rechnung, weil einzelne Speicher stärker schwanken. Wo ein Speicher nie so niedrige Füllstände hatte, ist die Leistung bei niedrigem Füllstand angenommen (siehe Hinweis am Speicher).</p>' + meta(v, esc(v.quelle || "")));
  }

  function renderStoerungen(d) {
    var nd = noData(d, "Störungen"); if (nd) return set("cStoerungen", nd);
    if (!d.meldungen) return set("cStoerungen", errNote(d) + hint("Keine Daten."));
    function dat(s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "offen"; }
    var rows = d.meldungen.slice(0, 12).map(function (m) {
      return "<tr><td>" + esc(m.anlage || m.ereignis || "–") + '<div class="meta" style="margin:0">' + esc(m.betreiber || "") + (m.richtung ? " · " + esc(m.richtung) : "") + (m.ereignis ? " · " + esc(m.ereignis) : "") + '</div>' + (m.hinweis ? '<div class="meta" style="margin:0">' + esc(m.hinweis.slice(0, 110)) + (m.hinweis.length > 110 ? " …" : "") + "</div>" : "") + '</td><td class="mob-aus">' + esc(m.dauer ? "Dauerregel" : m.art || "–") + '</td><td class="n">' + dat(m.von) + " – " + dat(m.bis) + '</td><td class="n">' + (m.nicht_verfuegbar_gwh == null ? "–" : nf0.format(m.nicht_verfuegbar_gwh)) + (m.technisch_gwh ? " von " + nf0.format(m.technisch_gwh) : "") + "</td></tr>";
    }).join("");
    set("cStoerungen", errNote(d) + '<div class="big">' + d.anzahl + ' <span class="unit">Meldungen (' + d.geplant + " geplant, " + d.ungeplant + " ungeplant" + (d.dauerregeln ? ", " + d.dauerregeln + " Dauerregeln" : "") + ')</span></div><p class="meta" style="margin-top:4px">Einschränkungen der Transportkapazität im deutschen Gasnetz in den nächsten 180 Tagen, zusammen ' + nf0.format(d.summe_nicht_verfuegbar_gwh) + " GWh/Tag." +
      (d.dauerregeln ? " Davon sind " + nf0.format(d.dauerregeln_summe_gwh || 0) + " GWh/Tag Dauerregeln (mehrjährige Standardtexte zu Auktionen, kein aktueller Vorfall)." : "") + "</p>" +
      '<table><tr><th>Anlage</th><th class="mob-aus">Art</th><th class="n">Zeitraum</th><th class="n">nicht verfügbar GWh/Tag</th></tr>' + rows + "</table>" +
      '<p class="hint">Das sind eingeschränkte Transportkapazitäten, keine ausgefallenen Gasmengen. Viele Meldungen sind langfristige Kapazitätsbeschränkungen oder laufen bis weit in die Zukunft. Ob sich eine Einschränkung auf die Gasflüsse auswirkt, zeigen die Meldungen nicht. Probleme im Schiffsverkehr zu LNG-Terminals und Wartungen im Ausland (z. B. Norwegen) sind hier nicht erfasst, dazu habe ich keine offene Datenquelle gefunden.</p>' + meta(d, esc(d.quelle || "")));
  }
  function renderVersorgung(v, u) {
    var nd = noData(v, "Versorgung"); if (nd) return set("cVersorgung", nd);
    if (!v.szenarien) return set("cVersorgung", errNote(v) + hint(v.hinweis || "Keine Daten."));
    function dat(s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) : "–"; }
    var n = v.szenarien, nk = n.normal.konstant, nf_ = n.normal.faellt, kk = n.kalt.faellt;
    var ok = nk.fehl_twh === 0 && nf_.fehl_twh === 0;
    var kopf = ok ? (nk.fuellstand_ende < 10 ? "Im normalen Winter gerade noch" : "Im normalen Winter ja") : "Im normalen Winter nicht ganz";
    var namen = { mild: "Milder Winter", normal: "Normaler Winter", kalt: "Kalter Winter" }, farben = { mild: "var(--green)", normal: "var(--blue)", kalt: "var(--red)" };
    var rows = ["mild", "normal", "kalt"].map(function (k) {
      var a = n[k].konstant, b = n[k].faellt;
      function z(x) { return x.fehl_twh > 0 ? "<strong>" + nf.format(x.fehl_twh) + " TWh</strong><div class=\"meta\" style=\"margin:0\">ab " + dat(x.fehl_erster) + ", Spitze " + nf0.format(x.fehl_spitze_gwh) + " GWh/Tag</div>" : "keine"; }
      return '<tr><td><span style="color:' + farben[k] + '">■</span> ' + namen[k] + '</td><td class="n">' + z(a) + '</td><td class="n">' + z(b) + "</td></tr>";
    }).join("");
    var sens = (v.importausfall || []).map(function (e) {
      function z(x) { return x.fehl_twh > 0 ? nf.format(x.fehl_twh) + " TWh ab " + dat(x.fehl_erster) : "keine Fehlmenge"; }
      return "<tr><td>" + esc(e.fall) + '<div class="meta" style="margin:0">' + nf0.format(e.gwh_tag) + ' GWh/Tag weniger</div></td><td class="n">' + nf0.format(e.normal.fuellstand_ziel_tag) + ' %<div class="meta" style="margin:0">' + z(e.normal) + '</div></td><td class="n">' + nf0.format(e.kalt.fuellstand_ziel_tag) + ' %<div class="meta" style="margin:0">' + z(e.kalt) + "</div></td></tr>";
    }).join("");
    var reg = "";
    if (u && u.anlagen) {
      var l = u.anlagen.filter(function (a) { return a.szenarien.kalt.faellt.erster_engpass; }).map(function (a) { return esc(a.name) + " ab " + dat(a.szenarien.kalt.faellt.erster_engpass); });
      reg = '<li><strong>Brandenburger Umfeld:</strong> ' + (l.length ? "Im kalten Winter mit sinkender Leistung wird die Ausspeicherleistung bei " + l.join(", ") + " knapp. " : "Im kalten Winter kein Leistungsengpass bei den fünf Speichern. ") + "Im normalen Winter fällt der Füllstand dort " + (u.gesamt && u.gesamt.normal.konstant.erreicht["30"] ? "ab " + dat(u.gesamt.normal.konstant.erreicht["30"]) + " unter 30 %." : "nicht unter 30 %.") + "</li>";
    }
    var ziel = v.ziel;
    set("cVersorgung", errNote(v) + '<div class="big">' + kopf + "</div>" +
      '<p style="margin:6px 0 0">Reichen Speicher und die heutigen Importe, um den Bedarf zu decken? ' + (ok ? "Nach dieser Rechnung entsteht im normalen Winter keine Fehlmenge, das Gas wird aber knapp, wenn der Füllstand sinkt." : "Nach dieser Rechnung fehlen im normalen Winter " + nf.format(Math.max(nk.fehl_twh, nf_.fehl_twh)) + " TWh.") + " Unter Fehlmenge ist Gas gemeint, das die Speicher wegen Leistungsgrenze oder Leere nicht mehr liefern könnten und das aus zusätzlichen Importen oder Einsparungen kommen müsste.</p>" +
      '<table style="margin-top:10px"><tr><th>Szenario</th><th class="n">Fehlmenge (Leistung bleibt)</th><th class="n">Fehlmenge (Leistung sinkt, Annahme)</th></tr>' + rows + "</table>" +
      '<h3 style="margin-top:14px">Was, wenn Importe wegfallen?</h3><table><tr><th>Fall</th><th class="n">Normaler Winter: Füllstand 1. Feb.</th><th class="n">Kalter Winter: Füllstand 1. Feb.</th></tr>' + sens + "</table>" +
      '<p class="meta">Rechnung mit Leistungsabfall (Annahme). Importausfälle gelten gleichmäßig bis 31. März, Windflaute und Kältewelle im Ausland nur für 14 Tage im Januar. Zusätzlicher Bedarf wird aus den Speichern gedeckt, bis diese leer sind.</p>' +
      '<h3 style="margin-top:14px">Ab wann könnte es zu Einsparungen kommen?</h3><ul class="plain">' +
      "<li>Einen <strong>festen Füllstand</strong>, ab dem Einsparungen angeordnet werden, gibt es nicht. Entscheidend ist die Lage im Gesamtsystem.</li>" +
      "<li>Als Orientierung gilt die Füllstandsvorgabe der Bundesnetzagentur: <strong>" + ziel.prozent + " % am 1. Februar 2027</strong>. Fällt der Füllstand deutlich darunter, steigt das Risiko. Im normalen Winter rechnet diese Seite mit " + nf0.format(nk.fuellstand_ziel_tag) + " % (Spanne etwa ±" + nf0.format(v.rueckrechnung_mittlerer_fehler_pp || 8) + " Prozentpunkte).</li>" +
      "<li>Rechnerisch tritt die erste <strong>Fehlmenge</strong> im kalten Winter " + (kk.fehl_erster ? "ab etwa " + dat(kk.fehl_erster) + " (Spitze " + nf0.format(kk.fehl_spitze_gwh) + " GWh/Tag)" : "bis 31. März nicht") + " auf, im normalen Winter " + ((nf_.fehl_erster || nk.fehl_erster) ? "ab etwa " + dat(nf_.fehl_erster || nk.fehl_erster) : "nicht") + ".</li>" +
      reg +
      "<li>Nach dem Notfallplan Gas ruft das Wirtschaftsministerium die Stufen aus (Frühwarn-, Alarm-, Notfallstufe). In der Notfallstufe kann die Bundesnetzagentur als Bundeslastverteiler den Gasverbrauch lenken, geschützte Kunden wie Haushalte und Krankenhäuser werden bevorzugt. Laut Bundesnetzagentur galt zuletzt die Frühwarnstufe, bitte dort den aktuellen Stand prüfen.</li></ul>" +
      '<p class="hint">Das ist ein Rechenmodell, keine Warnung und keine Prognose der Behörden. Importe, Verbrauch und Politik reagieren in der Realität auf niedrige Füllstände, das ist hier nicht abgebildet. Regionale Schwellen für Einsparungen gibt es nicht, Brandenburg wird über das Verbundnetz versorgt.</p>' + meta(v, esc(v.quelle || "")));
  }
  function renderUmfeld(d) {
    var nd = noData(d, "Umfeld"); if (nd) return set("cUmfeld", nd);
    if (!d.anlagen) return set("cUmfeld", errNote(d) + hint(d.hinweis || "Keine Daten."));
    var su = d.summe, rows = d.anlagen.map(function (a) {
      var nutz = a.ausspeicherleistung_gwh > 0 ? a.ausspeicherung_gwh / a.ausspeicherleistung_gwh * 100 : null;
      var col = a.fuellstand_prozent < 30 ? "var(--red)" : a.fuellstand_prozent < 60 ? "var(--orange)" : "var(--green)";
      return "<tr><td>" + esc(a.name) + '<div class="meta" style="margin:0">' + esc(a.region) + '</div></td><td class="n"><strong>' + nf.format(a.fuellstand_prozent) + ' %</strong><div class="meta" style="margin:0">' + nf2.format(a.kapazitaet_twh) + ' TWh</div></td><td class="n">' + nf0.format(a.ausspeicherung_gwh) + ' / ' + (a.ausspeicherleistung_gwh > 0 ? nf0.format(a.ausspeicherleistung_gwh) : "–") + '<div class="meta" style="margin:0">' + (nutz == null ? "" : nf0.format(nutz) + " % genutzt") + "</div></td></tr>";
    }).join("");
    var h = errNote(d) + '<div class="big">' + (su.fuellstand_prozent == null ? "–" : nf.format(su.fuellstand_prozent)) + ' <span class="unit">% im Umfeld</span></div><p class="meta" style="margin-top:4px">' + nf.format(su.gas_twh) + " von " + nf.format(su.kapazitaet_twh) + " TWh in " + d.anlagen.length + " Speichern · Ausspeicherung 7-Tage-Mittel " + nf0.format(su.ausspeicherung_7t_gwh) + " GWh/Tag (technisch möglich " + nf0.format(su.ausspeicherleistung_gwh) + " GWh/Tag)</p>" +
      '<table><tr><th>Speicher</th><th class="n">Füllstand</th><th class="n">Ausspeicherung heute / möglich (GWh/Tag)</th></tr>' + rows + "</table>";
    if (d.projektion && d.projektion.length > 1) {
      var last = d.projektion[d.projektion.length - 1];
      h += spark(d.projektion.map(function (p) { return [0, p[1]]; }), { label: "Voraussichtlicher Füllstand im Umfeld, 14 Tage", min: 0, max: 100 }) +
        '<p class="meta">Voraussichtlicher Füllstand im Umfeld in 14 Tagen (' + esc(last[0]) + "): " + nf.format(last[1]) + " %. " + (d.engpass_tage > 0 ? "An " + d.engpass_tage + " von " + d.projektion.length + " Tagen würde der Heizbedarf die gemeldete Ausspeicherleistung übersteigen, die Entnahme wäre dann begrenzt." : "Die gemeldete Ausspeicherleistung wird in der Vorausschau nicht überschritten.") + "</p>";
    }
    set("cUmfeld", h + '<p class="hint">Die Speicher sind nach ihrer Lage in Brandenburg und Nachbarländern ausgewählt, der Netzanschluss ist nicht geprüft. Die Ausspeicherleistung ist der von den Betreibern gemeldete Wert. Ob und wie stark sie bei niedrigem Füllstand sinkt, hängt vom Speichertyp ab, das ist hier nicht berechnet.</p>' + meta(d, esc(d.quelle || "")));
  }

  var MONATE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"], MSTART = [1, 32, 60, 91, 121, 152, 182, 213, 244, 274, 305, 335];
  function renderHist(d) {
    var nd = noData(d, "Jahresvergleich"); if (nd) return set("cHist", nd);
    if (!d.jahre) return set("cHist", errNote(d) + hint(d.hinweis || "Keine Verlaufsdaten."));
    var W = 320, H = 150, L = 28, T = 8, B = 20, pw = W - L - 6, ph = H - T - B;
    function x(t) { return L + (t - 1) / 365 * pw; }
    function y(v) { return T + (100 - v) / 100 * ph; }
    var g = "";
    [0, 25, 50, 75, 100].forEach(function (v) { g += '<line x1="' + L + '" x2="' + (W - 6) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="var(--sep)" stroke-width="0.6"/><text x="' + (L - 4) + '" y="' + (y(v) + 3) + '" text-anchor="end" font-size="8" fill="var(--muted)">' + v + "</text>"; });
    MSTART.forEach(function (t, i) { g += '<text x="' + x(t + 2) + '" y="' + (H - 6) + '" font-size="8" fill="var(--muted)">' + MONATE[i] + "</text>"; });
    var upper = [], lower = [];
    (d.band || []).forEach(function (b) { if (b[1] != null) { upper.push(x(b[0]).toFixed(1) + "," + y(b[2]).toFixed(1)); lower.unshift(x(b[0]).toFixed(1) + "," + y(b[1]).toFixed(1)); } });
    if (upper.length) g += '<polygon points="' + upper.concat(lower).join(" ") + '" fill="var(--blue)" opacity="0.16"/>';
    function line(arr, col, w, dash) { return arr && arr.length ? '<path d="' + arr.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1); }).join(" ") + '" fill="none" stroke="' + col + '" stroke-width="' + w + '" stroke-linejoin="round"' + (dash ? ' stroke-dasharray="3 3"' : "") + "/>" : ""; }
    var avg = (d.band || []).filter(function (b) { return b[3] != null; }).map(function (b) { return [b[0], b[3]]; });
    var cur = String(d.aktuelles_jahr), prev = String(d.aktuelles_jahr - 1);
    g += line(avg, "var(--muted)", 1, true) + line(d.jahre[prev], "var(--orange)", 1.4) + line(d.jahre[cur], "var(--blue)", 2.2);
    var c = d.jahre[cur] || [], last = c.length ? c[c.length - 1] : null, a = last ? (d.band[last[0] - 1] || [])[3] : null;
    var txt = last && a != null ? "Aktuell " + nf.format(last[1]) + " % gegenüber dem Mittel der Vorjahre von " + nf.format(a) + " % (" + (last[1] >= a ? "+" : "") + nf.format(last[1] - a) + " Prozentpunkte)." : "";
    set("cHist", errNote(d) + '<svg viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto" role="img" aria-label="Füllstand Deutschland im Jahresvergleich">' + g + "</svg>" +
      '<p class="meta"><span style="color:var(--blue)">■</span> ' + cur + ' · <span style="color:var(--orange)">■</span> ' + prev + ' · <span style="color:var(--muted)">- - -</span> Mittel ' + d.vorjahre[0] + "–" + d.vorjahre[d.vorjahre.length - 1] + " · helle Fläche: niedrigster bis höchster Wert dieser Jahre</p>" +
      (txt ? '<p style="margin:8px 0 0">' + esc(txt) + "</p>" : "") + meta(d, esc(d.quelle || "")));
  }

  var state = { scope: "de", wetter: null };
  function renderWetter(d) {
    state.wetter = d;
    var nd = noData(d, "Wetter"); if (nd) return set("cWetter", nd);
    var temps = state.scope === "bb" ? d.brandenburg : d.deutschland;
    if (!temps) return set("cWetter", errNote(d) + hint("Keine Wetterdaten."));
    var i0 = d.heute_index || 7, ort = state.scope === "bb" ? "Potsdam (Brandenburg)" : "Deutschland (Mittel aus 6 Großstädten)";
    var chips = d.tage.slice(i0, i0 + 7).map(function (t, k) {
      var dt = new Date(t + "T12:00:00"), v = temps[i0 + k];
      return '<div style="text-align:center;flex:1;min-width:0"><div class="meta" style="margin:0">' + (k ? dt.toLocaleDateString("de-DE", { weekday: "short" }) : "Heute") + '</div><div style="font-weight:600">' + (v == null ? "–" : nf0.format(v) + "°") + "</div></div>";
    }).join("");
    set("cWetter", errNote(d) + '<h3 style="margin-bottom:2px">' + esc(ort) + '</h3><div style="display:flex;gap:4px;margin:8px 0">' + chips + "</div>" +
      spark(temps.map(function (v) { return [0, v]; }), { label: "Tagesmitteltemperatur, 7 Tage zurück und 14 Tage voraus", mid: 15 }) +
      '<p class="meta">Tagesmittel der letzten 7 und der nächsten 14 Tage. Gestrichelt 15 °C: darunter wird geheizt, je kälter, desto mehr Gasverbrauch.</p>' + meta(d, esc(d.quelle || "")));
  }
  function renderBilanz(b, pipe, lng, v, hist) {
    var nd = noData(b, "Bundesnetzagentur"); if (nd) return set("cBilanz", nd);
    if (!b.tag) return set("cBilanz", errNote(b) + hint("Die Daten der Bundesnetzagentur werden gerade geholt."));
    var land = Object.keys(b.import_land || {}).filter(function (k) { return b.import_land[k] > 0; }).sort(function (x, y) { return b.import_land[y] - b.import_land[x]; });
    var rows = land.map(function (k) { return "<tr><td>" + esc(k) + '</td><td class="n">' + nf0.format(b.import_land[k]) + "</td></tr>"; }).join("") +
      "<tr><td>LNG-Terminals</td><td class=\"n\">" + nf0.format(b.import_lng || 0) + "</td></tr>" +
      "<tr><td><strong>Importe gesamt</strong></td><td class=\"n\"><strong>" + nf0.format(b.import_gesamt) + "</strong></td></tr>" +
      "<tr><td>abzüglich Exporte</td><td class=\"n\">−" + nf0.format(b.export_gesamt) + "</td></tr>" +
      "<tr><td>zuzüglich inländische Förderung</td><td class=\"n\">+" + nf0.format(b.foerderung) + "</td></tr>" +
      "<tr><td><strong>Zufuhr netto</strong></td><td class=\"n\"><strong>" + nf0.format(b.netto_gesamt) + "</strong></td></tr>";
    var ours = (pipe && pipe.summe_netto != null ? pipe.summe_netto : 0) + (lng && lng.summe ? lng.summe : 0);
    var vb = (b.verbrauch || {}).gesamt_w || {}, wk = vb.woche, vj = vb.jahr || [], last = vj[vj.length - 1], vorj = (vb["2025"] || [])[wk - 1], mit = (vb.mittel_1821 || [])[wk - 1];
    var test = "";
    var ja = hist && hist.jahre && hist.jahre[String(hist.aktuelles_jahr)], kapT = v && v.ausgangslage && v.ausgangslage.kapazitaet_twh;
    if (ja && ja.length >= 9 && kapT && b.verlauf_netto && b.verlauf_netto.length >= 7) {
      var hl = ja[ja.length - 1], h0 = ja[ja.length - 8], hd = new Date(hist.aktuelles_jahr, 0, hl[0]);
      var hs = hd.getFullYear() + "-" + ("0" + (hd.getMonth() + 1)).slice(-2) + "-" + ("0" + hd.getDate()).slice(-2);
      var vz = b.verlauf_netto.filter(function (p) { return p[0] <= hs; }).slice(-7);
      if (vz.length === 7) {
        var z7 = vz.reduce(function (a1, p) { return a1 + p[1]; }, 0) / 7, aus7 = (h0[1] - hl[1]) / 7 * kapT * 10, impl = z7 + aus7, ours7 = ours + (b.foerderung || 0) + aus7;
        test = '<h3 style="margin-top:12px">Gegenprobe: Geht die Rechnung auf?</h3><p class="meta" style="margin-top:0">Verbrauch = Zufuhr + Ausspeicherung aus den Speichern. Die Ausspeicherung kommt unabhängig von GIE (Füllstand), der Verbrauch unabhängig von der Bundesnetzagentur.</p>' +
          '<table><tr><th>Mittel der 7 Tage bis ' + esc(hs) + '</th><th class="n">GWh/Tag</th></tr>' +
          "<tr><td>Zufuhr netto laut Bundesnetzagentur</td><td class=\"n\">" + nf0.format(z7) + "</td></tr>" +
          "<tr><td>plus Ausspeicherung aus den Speichern (GIE)</td><td class=\"n\">" + nf0.format(aus7) + "</td></tr>" +
          "<tr><td><strong>= rechnerischer Verbrauch</strong></td><td class=\"n\"><strong>" + nf0.format(impl) + "</strong></td></tr>" +
          "<tr><td>Verbrauch laut Bundesnetzagentur (Woche " + wk + ")" + (vj.length > 1 ? ", Woche davor " + nf0.format(vj[vj.length - 2]) : "") + "</td><td class=\"n\">" + nf0.format(last) + "</td></tr>" +
          "<tr><td>Rechnung mit unserer ENTSOG-Zufuhr (" + nf0.format(ours + (b.foerderung || 0)) + " statt " + nf0.format(z7) + ")</td><td class=\"n\">" + nf0.format(ours7) + "</td></tr></table>" +
          '<p class="meta">Mit den Zahlen der Bundesnetzagentur geht die Bilanz auf, mit unserer ENTSOG-Summe nicht: ' + nf0.format(ours7) + ' GWh/Tag Verbrauch im November sind nicht plausibel. Die Unterschiede: bei Norwegen ist nur ein Einspeisepunkt öffentlich (Dornum), und an den virtuellen Handelspunkten mit Belgien und den Niederlanden sind Einspeisung und Ausfuhr nicht sauber trennbar. Deshalb rechnet die Prognose mit den Importen der Bundesnetzagentur. Unsere ENTSOG-Messpunkte bleiben als Detail in der Kachel „Pipeline-Importe nach Herkunft“.</p>';
      }
    }
    var jahr = vorj != null ? '<p class="meta" style="margin-top:8px">Verbrauch Woche ' + wk + ": " + nf0.format(last) + " GWh/Tag" + " (Vorjahr " + nf0.format(vorj) + (mit != null ? ", Mittel 2018 bis 2021: " + nf0.format(mit) : "") + ").</p>" : "";
    set("cBilanz", errNote(b) + '<p style="margin:0 0 6px">Amtliche Tageswerte der Bundesnetzagentur für den <strong>' + esc(b.tag) + "</strong> in GWh/Tag.</p>" +
      '<table><tr><th>Zufuhr</th><th class="n">GWh/Tag</th></tr>' + rows + "</table>" + jahr + test +
      '<p class="meta">Quelle: Bundesnetzagentur, Aktuelle Lage der Gasversorgung (Werte aus den Grafiken ausgelesen). Der Wochenverbrauch ist ein Mittelwert je Tag; Industrie und Haushalte/Gewerbe addieren sich dort nicht genau zum Gesamtwert.</p>');
  }
  function renderRueckblick(d) {
    var nd = noData(d, "Rückblick"); if (nd) return set("cRueckblick", nd);
    var ist = (d.tatsaechlich || []).map(function (x) { return "<tr><td>" + esc(x[0]) + '</td><td class="n">' + nf.format(x[1]) + " %</td></tr>"; }).join("");
    var rows = (d.eintraege || []).map(function (e) {
      var col = e.abweichung_pp == null ? "var(--muted)" : (Math.abs(e.abweichung_pp) <= 5 ? "var(--green)" : (Math.abs(e.abweichung_pp) <= 10 ? "var(--orange)" : "var(--red)"));
      return '<div class="fk" style="grid-template-columns:14px 1fr"><span class="dot" style="background:' + col + '"></span><div><strong>' + esc(e.quelle) + '</strong><div class="fk-w">Prognose: ' + esc(e.prognose) + '</div><div class="fk-w">Tatsächlich: ' + esc(e.tatsaechlich) + (e.abweichung_pp != null ? " (Abweichung " + (e.abweichung_pp > 0 ? "+" : "") + nf.format(e.abweichung_pp) + " Punkte)" : "") + '</div><div class="fk-j">' + esc(e.urteil) + "</div></div></div>";
    }).join("");
    set("cRueckblick", '<p style="margin:0 0 6px">So verlief der Winter tatsächlich (Füllstand Deutschland, GIE):</p><table><tr><th>Stichtag</th><th class="n">Füllstand</th></tr>' + ist + "</table>" +
      '<p class="meta">' + esc(d.temperatur || "") + "</p>" + '<h3 style="margin-top:12px">Was vorhergesagt wurde</h3>' + rows +
      '<p class="hint" style="margin-top:10px"><strong>Fazit:</strong> ' + esc(d.fazit || "") + '</p><p class="meta">' + esc(d.hinweis || "") + " Stand " + esc(d.stand || "") + ". Punkte: grün bis 5, orange bis 10, rot über 10 Prozentpunkte Abweichung.</p>");
  }
  function renderRisiko(v) {
    var nd = noData(v, "Risiko"); if (nd) return set("cRisiko", nd);
    var r = v && v.risiko;
    if (!r || r.fehler || !r.winter) return set("cRisiko", errNote(v) + hint((r && r.fehler) || "Noch keine Daten."));
    function pc(x) { return x == null ? "–" : (x === 0 ? "0" : nf0.format(x * 100)) + " %"; }
    var pz = r.perzentile;
    var wrows = r.winter.slice().sort(function (a, b) { return b.ziel - a.ziel; }).map(function (w) {
      return "<tr><td>" + esc(w.winter) + '</td><td class="n">' + nf.format(w.mittel_djf_c) + ' °C</td><td class="n">' + nf0.format(w.ziel) + ' %</td><td class="n">' + nf0.format(w.ende) + " %</td></tr>";
    }).join("");
    var h = '<p class="meta" style="margin-top:0">Die aktuelle Lage (Füllstand, Wettervorhersage der nächsten Tage) wird mit dem tatsächlichen Wetter von <strong>' + r.anzahl + " Wintern</strong> (" + esc(r.von) + " bis " + esc(r.bis) + ") durchgerechnet. Das zeigt, wie stark das Wetter das Ergebnis streut. Es sind keine Eintrittswahrscheinlichkeiten im strengen Sinn.</p>" +
      '<table><tr><th>Füllstand</th><th class="n">ungünstig (10 %)</th><th class="n">mittel</th><th class="n">günstig (90 %)</th></tr>' +
      '<tr><td>am 1. Februar</td><td class="n">' + nf0.format(pz.ziel.p10) + ' %</td><td class="n"><strong>' + nf0.format(pz.ziel.p50) + ' %</strong></td><td class="n">' + nf0.format(pz.ziel.p90) + " %</td></tr>" +
      '<tr><td>am 31. März</td><td class="n">' + nf0.format(pz.ende.p10) + ' %</td><td class="n"><strong>' + nf0.format(pz.ende.p50) + ' %</strong></td><td class="n">' + nf0.format(pz.ende.p90) + " %</td></tr></table>" +
      '<p style="margin:8px 0 0">In <strong>' + pc(r.anteil_unter30_feb) + '</strong> der Winter liegt der Füllstand am 1. Februar unter der Vorgabe von 30 %, in <strong>' + pc(r.anteil_unter20_irgendwann) + "</strong> fällt er unter 20 %.</p>" +
      '<p class="hint">Vorsicht beim Winterende: Im Rückblick rechnete das Modell das Winterende 2025/26 um 11 Punkte zu niedrig. Die Werte für 31. März und der Anteil mit Fehlmenge (' + pc(r.anteil_fehlmenge) + ") sind daher wahrscheinlich <strong>zu pessimistisch</strong>. Verlässlicher ist der 1. Februar (Abweichung im Rückblick etwa 3 bis 8 Punkte). Die Heizkurve ist auf Daten seit 2018 angepasst, die Winter 2009 bis 2017 liegen teils außerhalb davon.</p>" +
      '<details style="margin-top:6px"><summary style="cursor:pointer;color:var(--blue)">Alle Winter anzeigen</summary><table><tr><th>Wetter des Winters</th><th class="n">Dez.–Feb.</th><th class="n">1. Feb.</th><th class="n">31. März</th></tr>' + wrows + "</table></details>";
    var sp = r.sparen || [];
    if (sp.length) {
      function sx(x) { return x == null ? "über 60 %" : (x === 0 ? "keine" : nf.format(x * 100) + " %"); }
      h += '<h3 style="margin-top:14px">Wie viel Einsparung wäre nötig?</h3><p class="meta" style="margin-top:0">Durchschnittliche Einsparung gegenüber dem Winterverbrauch (' + nf0.format(r.verbrauch_basis_gwh) + " GWh/Tag, Bundesnetzagentur 2025) von jetzt bis 31. März, damit der Füllstand am Winterende nicht unter dem Ziel liegt. Zum Vergleich: 2022/23 wurden etwa 17,6 % gespart.</p>" +
        '<table><tr><th>Ziel am 31. März</th><th class="n">Normal</th><th class="n">Kalt</th><th class="n">ungünstiger Winter</th><th class="n">kältester Winter</th></tr>' +
        sp.map(function (z) { return "<tr><td>mindestens " + z.ziel_prozent + ' %</td><td class="n">' + sx(z.normal) + '</td><td class="n">' + sx(z.kalt) + '</td><td class="n">' + sx(z.p10_winter) + '<div class="meta" style="margin:0">' + esc(z.p10_name) + '</div></td><td class="n">' + sx(z.kaeltester) + '<div class="meta" style="margin:0">' + esc(z.kaeltester_name) + "</div></td></tr>"; }).join("") + "</table>" +
        '<p class="meta">Die 20-%-Marke entspricht der Gasmangellage-Anzeige dieser Seite, 30 % dem Vergleichswert, den ENTSOG für das Winterende in Europa verwendet. Die Werte folgen dem Modell und sind beim Winterende wohl eher zu hoch.</p>';
    }
    var st = r.spitzentag;
    if (st) {
      var zr = (st.zeilen || []).map(function (z) {
        var kol = z.reserve_tief_gwh != null && z.reserve_tief_gwh < 0 ? "var(--red)" : (z.reserve_tief_gwh != null && z.reserve_tief_gwh < 300 ? "var(--orange)" : "var(--green)");
        return "<tr><td>" + nf0.format(z.verbrauch_gwh) + '<div class="meta" style="margin:0">' + esc(z.beschreibung) + '</div></td><td class="n">' + nf0.format(z.bedarf_speicher_gwh) + '</td><td class="n">' + nf0.format(z.reserve_hoch_gwh) + '</td><td class="n" style="color:' + kol + '"><strong>' + (z.reserve_tief_gwh == null ? "–" : nf0.format(z.reserve_tief_gwh)) + "</strong></td></tr>";
      }).join("");
      var kt = (st.kaelteste_tage || []).slice(0, 4).map(function (k) { return "<tr><td>" + esc(k.tag) + '</td><td class="n">' + nf.format(k.temp_c) + ' °C</td><td class="n">' + nf0.format(k.entnahme_gwh) + '</td><td class="n">' + nf0.format(k.fuellstand) + " %</td></tr>"; }).join("");
      h += '<h3 style="margin-top:14px">Spitzentag: Reicht die Leistung?</h3><p class="meta" style="margin-top:0">Am kältesten Tag zählt nicht der Füllstand, sondern wie viel pro Tag geliefert werden kann. Zufuhr heute: ' + nf0.format(st.zufuhr_netto_gwh) + " GWh/Tag (Importe, LNG, Förderung abzüglich Export). Ausspeicherleistung: bis " + nf0.format(st.leistung_hoch_gwh) + " GWh/Tag bei gut gefüllten Speichern, etwa " + nf0.format(st.leistung_tief_gwh) + " bei 10 bis 20 % Füllstand.</p>" +
        '<table><tr><th>Verbrauch (GWh/Tag)</th><th class="n">aus Speichern</th><th class="n">Reserve (voll)</th><th class="n">Reserve (fast leer)</th></tr>' + zr + "</table>" +
        '<p class="meta">Die Spitzenwerte aus der Tabelle gelten für Tagesmittel. Die höchste je gemessene Entnahme war ' + nf0.format((st.max_entnahme || {}).gwh) + " GWh am " + esc((st.max_entnahme || {}).tag || "") + ". Kälteste Tage seit 2018:</p>" +
        '<table><tr><th>Tag</th><th class="n">Temperatur</th><th class="n">Entnahme</th><th class="n">Füllstand</th></tr>' + kt + "</table>" +
        '<p class="hint">Dieser Test nutzt gemessene Leistung und amtliche Verbrauchswerte, nicht die Modellkurve: Sie trifft Extremtage nicht (am 28.2.2018 mit −8,6 °C wurden 3 608 GWh entnommen, das Modell gibt dafür deutlich weniger an, auch weil die Importe damals niedriger waren). Rot: Die Leistung reicht bei fast leeren Speichern nicht.</p>';
    }
    set("cRisiko", errNote(v) + h);
  }
  function renderPipe(d, b) {
    var nd0 = noData(d, "Pipelines");
    var ent = "";
    if (!nd0 && d.gruppen && d.gruppen.length && d.gruppen[0].netto !== undefined) {
      var g0 = d.gruppen.slice().sort(function (a, c) { return (c.einspeisung || 0) - (a.einspeisung || 0); });
      ent = g0.map(function (x) { return "<tr><td>" + esc(x.name) + '</td><td class="n">' + (x.einspeisung == null ? "–" : nf0.format(x.einspeisung)) + '</td><td class="n">' + (x.ausfuhr == null ? "–" : nf0.format(x.ausfuhr)) + '</td><td class="n">' + (x.netto == null ? "–" : nf0.format(x.netto)) + "</td></tr>"; }).join("");
    }
    if (b && b.import_land && b.export_land) {
      var namen = Object.keys(b.import_land).concat(Object.keys(b.export_land).filter(function (k) { return !(k in b.import_land); }));
      var zeilen = namen.map(function (k) { var im = b.import_land[k] || 0, ex = b.export_land[k] || 0; return { k: k, im: im, ex: ex, n: im - ex }; }).filter(function (z) { return z.im || z.ex; }).sort(function (x, y) { return y.n - x.n; });
      var rows2 = zeilen.map(function (z) { return "<tr><td>" + esc(z.k) + '</td><td class="n">' + nf0.format(z.im) + '</td><td class="n">' + nf0.format(z.ex) + '</td><td class="n"><strong>' + nf0.format(z.n) + "</strong></td></tr>"; }).join("");
      var verl = (b.verlauf_netto || []).map(function (p) { return [0, p[1]]; });
      return set("cPipe", errNote(b) + '<div class="big">' + nf0.format(b.netto_pipeline) + ' <span class="unit">GWh/Tag Pipeline netto</span></div><p class="meta" style="margin-top:4px">Amtliche Werte der Bundesnetzagentur für den ' + esc(b.tag) + ". Dazu kommen LNG (" + nf0.format(b.import_lng || 0) + ") und inländische Förderung (" + nf0.format(b.foerderung || 0) + "), zusammen " + nf0.format(b.netto_gesamt) + " GWh/Tag Zufuhr.</p>" +
        spark(verl, { label: "Zufuhr netto, 14 Tage", minSpan: 100 }) +
        '<table><tr><th>Herkunft</th><th class="n">Import</th><th class="n">Export</th><th class="n">Netto</th></tr>' + rows2 + "</table>" +
        (ent ? '<details style="margin-top:8px"><summary style="cursor:pointer;color:var(--blue)">ENTSOG-Messpunkte (unvollständig)</summary><p class="meta">Die öffentlichen ENTSOG-Messpunkte erfassen nur etwa die Hälfte der Zufuhr: Bei Norwegen ist nur ein Einspeisepunkt (Dornum) öffentlich, und an den Handelspunkten mit Belgien und den Niederlanden sind Einspeisung und Ausfuhr nicht trennbar. Die Gegenprobe steht in der Kachel „Verbrauch und Gasbilanz“. Stand ' + esc(d.tag) + ', GWh/Tag.</p><table><tr><th>Herkunft</th><th class="n">Einspeisung</th><th class="n">Ausfuhr</th><th class="n">Netto</th></tr>' + ent + "</table></details>" : "") +
        '<p class="meta">Quelle: Bundesnetzagentur, Aktuelle Lage der Gasversorgung (Werte aus den Grafiken ausgelesen), ENTSOG.</p>');
    }
    var nd = noData(d, "Pipelines"); if (nd) return set("cPipe", nd);
    if (!d.gruppen || !d.gruppen.length || d.gruppen[0].netto === undefined) return set("cPipe", errNote(d) + hint("Die Pipeline-Daten werden gerade neu berechnet."));
    var g = d.gruppen.slice().sort(function (a, b) { return (b.einspeisung || 0) - (a.einspeisung || 0); });
    var rows = g.map(function (x) {
      return "<tr><td>" + esc(x.name) + '</td><td class="n">' + (x.einspeisung == null ? "–" : nf0.format(x.einspeisung)) + '</td><td class="n">' + (x.ausfuhr == null ? "–" : nf0.format(x.ausfuhr)) + '</td><td class="n"><strong>' + (x.netto == null ? "–" : nf0.format(x.netto)) + "</strong></td></tr>";
    }).join("");
    set("cPipe", errNote(d) + '<div class="big">' + nf0.format(d.summe_netto) + ' <span class="unit">GWh/Tag netto</span></div><p class="meta" style="margin-top:4px">Einspeisung nach Deutschland insgesamt ' + nf0.format(d.summe_einspeisung) + " GWh/Tag, davon läuft ein Teil wieder hinaus.</p>" +
      spark((d.verlauf || []).map(function (p) { return [0, p[1]]; }), { label: "Netto-Importe, 10 Tage", minSpan: 100 }) +
      '<table><tr><th>Herkunft</th><th class="n">Einspeisung</th><th class="n">Ausfuhr</th><th class="n">Netto</th></tr>' + rows + "</table>" +
      '<p class="meta">Angaben in GWh pro Tag für den ' + esc(d.tag) + " (neuester Tag, für den alle Länder gemeldet haben). Netto = Einspeisung minus Ausfuhr an denselben Punkten. Wo beides fast gleich hoch ist (z. B. Niederlande, Belgien, Tschechien), fließt das Gas vermutlich überwiegend durch Deutschland hindurch.</p>" + meta(d, esc(d.quelle || "")));
  }
  function renderLngEin(d) {
    var nd = noData(d, "LNG"); if (nd) return set("cLng", nd);
    if (!d.terminals || !d.terminals.length || d.terminals[0].einspeisung === undefined) return set("cLng", errNote(d) + hint("Die LNG-Daten werden gerade neu berechnet."));
    var items = d.terminals.map(function (t) { return [t.name, t.einspeisung]; }).sort(function (a, b) { return (b[1] || 0) - (a[1] || 0); });
    set("cLng", errNote(d) + '<div class="big">' + nf0.format(d.summe) + ' <span class="unit">GWh/Tag gesamt</span></div>' + bars(items, "GWh/d") +
      '<p class="meta">Einspeisung der deutschen LNG-Terminals ins Gasnetz am ' + esc(d.tag) + "</p>" + meta(d, esc(d.quelle || "")));
  }

  function uhrzeit(ms) { return new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }); }
  function renderPreis(d) {
    var nd = noData(d, "Strompreis"); if (nd) return set("cPreis", nd);
    var pa = d.preis_aktuell, p = pa && pa.eur_mwh != null ? pa.eur_mwh : d.preis_eur_mwh;
    var auf = pa && pa.aufloesung ? pa.aufloesung : "Stundenmittel, Day-Ahead";
    var zeit = pa && pa.zeit_ms ? "ab " + uhrzeit(pa.zeit_ms) + " Uhr" : "";
    var m = d.preis_morgen, morgen = "";
    if (m && (m.mittel != null || m.verlauf)) {
      morgen = '<h3>Morgen (Day-Ahead)</h3><p class="meta" style="margin-top:0">Ø ' + nf0.format(m.mittel) + " €/MWh, niedrigster " + nf0.format(m.min) + ", höchster " + nf0.format(m.max) + " €/MWh.</p>" +
        spark((m.verlauf || []).map(function (x) { return Array.isArray(x) ? x : [0, x]; }), { label: "Strompreis morgen" });
    }
    set("cPreis", errNote(d) + (p == null ? hint("Kein Preis verfügbar.") : '<div class="big">' + nf2.format(p) + ' <span class="unit">€/MWh</span></div><p class="meta" style="margin-top:4px">Aktuell ' + esc(zeit) + " · " + esc(auf) + "</p>" +
      spark(d.preis_verlauf || [], { label: "Strompreis, letzte 48 Stunden" }) + '<p class="meta">Verlauf der letzten 48 Stunden bis jetzt. Day-Ahead-Preis Deutschland/Luxemburg.</p>' + morgen) + meta(d, "SMARD.de, CC BY 4.0"));
  }
  function renderMix(d) {
    var nd = noData(d, "Stromerzeugung"); if (nd) return set("cMix", nd);
    var m = d.erzeugung_mw || {}, items = Object.keys(m).map(function (k) { return [k, m[k]]; }).filter(function (i) { return i[0] !== "Pumpspeicher"; }).sort(function (a, b) { return b[1] - a[1]; });
    var sum = items.reduce(function (a, i) { return a + i[1]; }, 0), ee = ["Wind offshore", "Wind onshore", "Photovoltaik", "Wasserkraft", "Sonstige Erneuerbare"];
    var eeSum = items.reduce(function (a, i) { return a + (ee.indexOf(i[0]) >= 0 ? i[1] : 0); }, 0);
    set("cMix", errNote(d) + '<div class="big">' + (sum ? nf0.format(eeSum / sum * 100) : "–") + ' <span class="unit">% erneuerbar an der Erzeugung</span></div>' +
      bars(items, "MW") + '<p class="meta">Erzeugung gesamt ' + nf0.format(sum) + " MW" + (d.verbrauch_mw != null ? " · Verbrauch (Netzlast) " + nf0.format(d.verbrauch_mw) + " MW" : "") + " · Deutschland, nicht Brandenburg</p>" +
      meta(d, d.daten_stand_ms ? "Messwerte von " + when(d.daten_stand_ms) : ""));
  }

  function renderFreq(d) {
    var nd = noData(d, "Netzfrequenz"); if (nd) return set("cFreq", nd);
    if (d.hz == null) return set("cFreq", errNote(d) || hint("Keine Frequenz verfügbar."));
    var S = window.Schwellen, t = S.freqZeit(d), frisch = S.freqFrisch(d), st = frisch ? S.freqStufe(S.freqAbw(d.hz)) : "grau";
    var cls = { gruen: "", gelb: "warn", rot: "bad", grau: "grau" }[st], txt = { gruen: "im Normalbereich", gelb: "leicht abweichend", rot: "deutliche Abweichung", grau: "älter als 15 min, nicht bewertet" }[st];
    set("cFreq", errNote(d) + '<div class="big">' + nf3.format(d.hz) + ' <span class="unit">Hz</span> <span class="pill ' + cls + '">' + txt + "</span></div>" +
      '<p class="meta" style="margin-top:4px">Einzelwert von ' + esc(S.uhrzeit(t)) + " Uhr</p>" +
      spark(d.verlauf || [], { label: "Netzfrequenz, 24 Stunden", mid: 50, min: 49.9, max: 50.1 }) +
      '<p class="meta">Sollwert 50,000 Hz. Gelb ab ' + S.freq.gelb + " mHz, rot ab " + S.freq.rot + " mHz Abweichung. Gestrichelt: 50 Hz. Verlauf der letzten 24 Stunden, ein Wert je Abruf.</p>" +
      meta(d, "Quelle: " + esc(d.quelle || "") + ". Momentaufnahme beim letzten Abruf, nicht live."));
  }

  function renderStrom50(d) {
    var nd = noData(d, "Strom 50Hertz"); if (nd) return set("cStrom50", nd);
    var a = d.aktuell_mw;
    if (!a) return set("cStrom50", errNote(d) || hint("Keine Daten für die Regelzone."));
    var items = [["Verbrauch (Last)", a.last], ["Wind an Land", a.wind_onshore], ["Photovoltaik", a.pv], ["Braunkohle", a.braunkohle], ["Erdgas", a.erdgas]];
    set("cStrom50", errNote(d) + '<div class="big">' + (d.anteil_wind_pv_an_last_prozent != null ? nf0.format(d.anteil_wind_pv_an_last_prozent) : "–") + ' <span class="unit">% Wind + Sonne an der Last</span></div>' +
      bars(items, "MW", Math.max.apply(null, items.map(function (i) { return i[1] || 0; })) || 1) +
      '<p class="meta">Regelzone 50Hertz (Berlin, Brandenburg und der Norden und Osten Deutschlands), nicht nur Brandenburg. Viertelstundenwerte' + (d.daten_stand_ms ? " von " + when(d.daten_stand_ms) : "") + ", rund 45 Minuten Verzug.</p>" + meta(d, "SMARD.de, CC BY 4.0"));
  }

  function renderKraft(d) {
    var nd = noData(d, "Kraftstoff"); if (nd) return set("cKraft", nd);
    if (!d.preise) return set("cKraft", errNote(d) + hint(d.hinweis || "Keine Preise."));
    var n = { diesel: "Diesel", e5: "Super E5", e10: "Super E10" }, rows = Object.keys(d.preise).map(function (k) {
      var p = d.preise[k]; return "<tr><td>" + n[k] + '</td><td class="n">' + nf2.format(p.min) + '</td><td class="n"><strong>' + nf2.format(p.median) + '</strong></td><td class="n mob-aus">' + nf2.format(p.max) + '</td><td class="n mob-aus">' + p.anzahl + "</td></tr>";
    }).join("");
    set("cKraft", errNote(d) + '<table><tr><th>Sorte</th><th class="n">günstigste €/l</th><th class="n">mittlere €/l</th><th class="n mob-aus">teuerste €/l</th><th class="n mob-aus">Tankstellen</th></tr>' + rows + "</table>" +
      '<p class="meta">Nur geöffnete Tankstellen in Brandenburg (' + d.stationen + " erfasst). Auf dem Telefon sind die Spalten „teuerste“ und „Tankstellen“ ausgeblendet; breiter Bildschirm zeigt alle.</p>" + meta(d, esc(d.quelle || "")));
  }

  function renderOel(d) {
    var nd = noData(d, "Rohöl"); if (nd) return set("cOel", nd);
    if (d.brent_usd == null) return set("cOel", errNote(d) || hint("Kein Rohölpreis verfügbar."));
    var up = d.aenderung_prozent >= 0;
    set("cOel", errNote(d) + '<div class="big">' + nf2.format(d.brent_usd) + ' <span class="unit">US-Dollar je Barrel</span></div><p style="margin:4px 0;color:var(--' + (up ? "bad" : "ok") + ')">' +
      (up ? "▲ " : "▼ ") + nf2.format(Math.abs(d.aenderung_prozent)) + ' % zum Vortag</p>' + spark((d.verlauf || []).map(function (p) { return [0, p[1]]; }), { label: "Brent, 60 Tage" }) +
      '<p class="meta">Kursdatum ' + esc(d.datum) + ", verzögert</p>" + meta(d, esc(d.quelle || "")));
  }

  function rerenderScope(sc) {
    state.scope = sc;
    if (state.wetter) renderWetter(state.wetter);
    if (state.ueber) renderUeberblick(state.ueber[0], state.ueber[1]);
    if (state.alle) renderFaktoren(state.alle);
  }
  // Abbildung Kachel -> (Funktion, Dateien). Reihenfolge der Dateien = Argumente.
  var R = {
    cSpeicherDE: [renderSpeicherDE, ["gas_speicher", "gas_historie"]], cSpeicherBB: [renderSpeicherBB, ["gas_speicher"]],
    cLng: [renderLngEin, ["gas_lng"]], cPipe: [renderPipe, ["gas_pipeline", "bnetza_gas"]],
    cPreis: [renderPreis, ["strom"]], cMix: [renderMix, ["strom"]], cFreq: [renderFreq, ["frequenz"]], cStrom50: [renderStrom50, ["strom_50hertz"]], cKraft: [renderKraft, ["kraftstoff"]],
    cOel: [renderOel, ["rohoel"]], cReichDE: [renderReich, ["reichweite", "gas_vorausschau"]], cHist: [renderHist, ["gas_historie"]],
    cWetter: [renderWetter, ["wetter"]], cEuropa: [renderEuropa, ["gas_europa"]], cAnlagen: [renderAnlagen, ["gas_anlagen"]],
    cTtf: [renderTtf, ["gaspreis", "gas_preisanalyse"]], cLngTanks: [renderLngTanks, ["lng_tanks"]], cUmfeld: [renderUmfeld, ["gas_umfeld"]],
    cVorausschau: [renderVorausschau, ["gas_vorausschau", "prognose_verlauf"]], cEinsp: [renderEinsp, ["gas_vorausschau"]],
    cUmfeldVor: [renderUmfeldVor, ["gas_umfeld_vorausschau", "gas_umfeld"]], cStoerungen: [renderStoerungen, ["gas_stoerungen"]],
    cUeberblick: [renderUeberblick, ["gas_vorausschau", "gas_umfeld_vorausschau"]], cVerstromung: [renderVerstromung, ["gas_vorausschau"]],
    cModell: [renderModellFaktoren, ["gas_vorausschau", "faktoren_extra"]], cAusland: [renderAusland, ["gas_vorausschau", "gas_pipeline", "auslandseinfluss", "faktoren_extra"]],
    cMassnahmen: [renderMassnahmen, ["massnahmen", "gas_vorausschau"]], cPruefung: [renderPruefung, ["modellpruefung"]],
    cPreise: [renderPreise, ["verbraucherpreise"]], cBilanz: [renderBilanz, ["bnetza_gas", "gas_pipeline", "gas_lng", "gas_vorausschau", "gas_historie"]],
    cRueckblick: [renderRueckblick, ["prognose_rueckblick"]], cRisiko: [renderRisiko, ["gas_vorausschau"]],
    cVersorgung: [renderVersorgung, ["gas_vorausschau", "gas_umfeld_vorausschau"]]
  };
  window.LegacyRender = {
    kaelteHtml: kaelteHtml, R: R, state: state, setScope: rerenderScope, esc: esc, when: when, nf: nf, nf0: nf0, nf2: nf2, nf3: nf3, spark: spark,
    faktoren: function (alle) { state.alle = alle; renderFaktoren(alle); },
    ids: Object.keys(R).concat(["cReichBB", "cFaktoren"]),
    waehleSzenario: function (k) { state.sel = k; }
  };
})();