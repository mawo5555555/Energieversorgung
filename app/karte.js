/* Energie Brandenburg · Seite „Stromkarte“ (v1.5.0): Deutschland als eigenes SVG.
 * Daten: ../data/karte_laender.json (BKG VG250, vereinfacht), ../data/anlagen.json (MaStR, monatlich), ../data/strom_plus.json (stündlich: Grenzflüsse, DWD, Mix).
 * Bedienung: Ziehen = verschieben, zwei Finger / Mausrad / Doppelklick = zoomen, Antippen = Steckbrief. Kein Fremdcode, keine Kacheln. */
(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  function A() { return window.EnergieApp; }
  function F() { return window.Fmt; }
  function esc(s) { return F().esc(s); }
  function zahl(v, n) { return F().zahl(v, n); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }

  /* Projektion: Längengrad mit cos(51°) gestaucht, 1° Breite = 100 Einheiten */
  var X0 = 5.5, Y0 = 55.3, KX = 62.9, VB = { x: -30, y: -85, w: 700, h: 915 };
  function px(lon) { return (lon - X0) * KX; }
  function py(lat) { return (Y0 - lat) * 100; }
  function pfad(ring) { var d = ""; for (var i = 0; i < ring.length; i++) d += (i ? "L" : "M") + px(ring[i][0]).toFixed(1) + " " + py(ring[i][1]).toFixed(1); return d + "Z"; }

  var TYPEN = {
    wind: { n: "Windpark an Land", f: "#4fb3ff", e: "Wind an Land", inst: "Wind onshore", eb: "wind" },
    wind_see: { n: "Windpark auf See", f: "#8fa8ff", e: "Wind auf See", inst: "Wind offshore", eb: "wind" },
    pv: { n: "Solarpark", f: "#ffd23f", e: "Sonne", inst: "Solar AC", eb: "pv" },
    braunkohle: { n: "Braunkohle-Kraftwerk", f: "#c98b55", e: "Braunkohle", inst: "Fossil brown coal / lignite", eb: "kraft" },
    steinkohle: { n: "Steinkohle-Kraftwerk", f: "#b3b9c4", e: "Steinkohle", inst: "Fossil hard coal", eb: "kraft" },
    gas: { n: "Gaskraftwerk", f: "#ff9a3c", e: "Erdgas", inst: "Fossil gas", eb: "kraft" },
    oel: { n: "Öl-Kraftwerk", f: "#e27bff", e: "Öl", inst: "Fossil oil", eb: "kraft" },
    muell: { n: "Abfallverbrennung", f: "#b48cff", e: null, inst: null, eb: "kraft" },
    sonst: { n: "Sonstige Anlage", f: "#8a909b", e: null, inst: null, eb: "kraft" },
    wasser: { n: "Wasserkraft", f: "#36c2e0", e: "Laufwasser", inst: "Hydro", eb: "wasser" },
    bio: { n: "Biomasse", f: "#9bd650", e: "Biomasse", inst: "Biomass", eb: "wasser" },
    speicher: { n: "Speicher", f: "#3ddc84", e: null, inst: null, eb: "speicher" }
  };
  var EBENEN = [
    { k: "flows", t: "Grenzflüsse", f: "#4fb3ff", an: true },
    { k: "wind", t: "Windparks", f: "#4fb3ff", an: true },
    { k: "kraft", t: "Kraftwerke", f: "#ff9a3c", an: true },
    { k: "pv", t: "Solar", f: "#ffd23f", an: false },
    { k: "speicher", t: "Speicher", f: "#3ddc84", an: false },
    { k: "wasser", t: "Wasser und Biomasse", f: "#36c2e0", an: false },
    { k: "hgue", t: "Gleichstrom-Trassen", f: "#c08cff", an: true },
    { k: "dwd", t: "Unwetter", f: "#ff5a5a", an: true }
  ];
  var NACHBAR = {   // [Name, außen lon, lat, innen lon, lat]
    "Denmark": ["Dänemark", 9.9, 55.75, 9.6, 54.85, "end"], "Norway": ["Norwegen", 7.0, 55.9, 8.5, 54.45], "Sweden": ["Schweden", 12.6, 55.7, 11.1, 54.25, "start"],
    "Poland": ["Polen", 15.9, 52.6, 14.55, 52.6, "end"], "Czech Republic": ["Tschechien", 13.9, 49.6, 12.55, 50.15], "Austria": ["Österreich", 13.9, 46.9, 12.95, 47.65],
    "Switzerland": ["Schweiz", 8.0, 46.8, 8.2, 47.6], "France": ["Frankreich", 6.3, 48.4, 7.65, 48.85], "Luxembourg": ["Luxemburg", 5.5, 49.9, 6.35, 49.75],
    "Belgium": ["Belgien", 5.5, 50.7, 6.15, 50.65], "Netherlands": ["Niederlande", 5.55, 52.4, 6.85, 52.35]
  };
  var HGUE = [
    { id: "ultranet", n: "Ultranet", s: "in Betrieb", pkt: [[6.62, 51.27], [7.0, 50.75], [7.55, 50.15], [8.2, 49.6], [8.45, 49.25]], t: "Osterath (NRW) – Philippsburg (BW), 2 GW. Nach Angabe seit 04.12.2026 in Betrieb (Status noch nicht gegengeprüft)." },
    { id: "suedlink1", n: "SuedLink", s: "im Bau", pkt: [[9.15, 53.9], [9.55, 53.0], [9.8, 52.2], [9.7, 51.5], [9.6, 50.6], [9.3, 49.8], [9.1, 49.1]], t: "Brunsbüttel (SH) – Großgartach (BW), 2 GW, überwiegend Erdkabel. Im Bau." },
    { id: "suedlink2", n: "SuedLink Wilster–Bayern", s: "im Bau", pkt: [[9.4, 53.92], [9.9, 53.0], [10.0, 52.2], [10.0, 51.4], [10.1, 50.7], [10.2, 50.0]], t: "Wilster (SH) – Bergrheinfeld/West (BY), 2 GW. Im Bau." },
    { id: "suedostlink", n: "SuedOstLink", s: "im Bau", pkt: [[11.63, 52.28], [11.9, 51.5], [11.95, 50.8], [12.0, 50.2], [12.2, 49.5], [12.2, 48.6]], t: "Wolmirstedt (ST) – Isar/Landshut (BY), 2 GW, Erdkabel. Im Bau." }
  ];
  var KUERZEL = { "Baden-Württemberg": "BW", "Bayern": "BY", "Berlin": "BE", "Brandenburg": "BB", "Bremen": "HB", "Hamburg": "HH", "Hessen": "HE", "Mecklenburg-Vorpommern": "MV", "Niedersachsen": "NI", "Nordrhein-Westfalen": "NW", "Rheinland-Pfalz": "RP", "Saarland": "SL", "Sachsen": "SN", "Sachsen-Anhalt": "ST", "Schleswig-Holstein": "SH", "Thüringen": "TH" };
  var STUFE_N = ["keine Warnung", "Wetterwarnung", "Markante Warnung", "Unwetterwarnung", "Extreme Unwetterwarnung"];
  var STUFE_F = ["#ffffff", "#ffd23f", "#ff9a3c", "#ff4d4d", "#c05cff"];

  var geo = null, anl = null, laedt = null, wurzel = null, svg = null, welt = null, gebaut = false;
  var an = {}; EBENEN.forEach(function (e) { an[e.k] = e.an; });
  var T = { s: 1, tx: 0, ty: 0 }, laender = {}, punkteGrp = {}, labelEls = [], flowG = null, dwdG = null, ausgewaehlt = null;
  var inst = {}, mixNow = {}, kreise = null, reg = null, detailAn = false, kreisG = null;
  var DETAIL_AB = 3.4, REGION = "Oberhavel";

  function laden() {
    if (laedt) return laedt;
    function holenJ(n) { return fetch(A().DATA_PFAD + n + ".json").then(function (r) { if (!r.ok) throw new Error(n + ": HTTP " + r.status); return r.json(); }); }
    var opt = function (n) { return holenJ(n).catch(function (e) { A().log("fehler", "Karte (Detail): " + e.message); return null; }); };
    laedt = Promise.all([holenJ("karte_laender"), holenJ("anlagen"), opt("karte_kreise"), opt("anlagen_region")]).then(function (r) { geo = r[0]; anl = r[1]; kreise = r[2]; reg = r[3]; vorbereiten(); }).catch(function (e) { laedt = null; throw e; });
    return laedt;
  }
  function imPoly(x, y, ring) { var in_ = false; for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) { var xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) in_ = !in_; } return in_; }
  function vorbereiten() {   // Region: bundesweite Windparks/Solarparks innerhalb der Detail-Kreise werden im Detailmodus durch Einzelanlagen ersetzt
    if (!reg || !kreise) { reg = null; return; }
    var rs = []; kreise.kreise.forEach(function (k) { k.ringe.forEach(function (r) { rs.push(r); }); });
    anl.anlagen.forEach(function (a) { if ((a.t === "wind" || a.t === "pv") && a.la > 52 && a.la < 54 && a.lo > 11.5 && a.lo < 14.8) a.inReg = rs.some(function (r) { return imPoly(a.lo, a.la, r); }); });
    reg.anlagen.forEach(function (a) { a.x = px(a.lo); a.y = py(a.la); });
  }
  function plus() { return A().daten.strom_plus || null; }

  /* ---------- Aufbau ---------- */
  function bauen(s) {
    wurzel = s;
    s.innerHTML =
      '<h2 class="st">Stromkarte</h2><p class="unter st">Großanlagen, Grenzflüsse und Wetterwarnungen auf einen Blick.</p>' +
      '<section class="kachel st ka-k"><div class="ka-chips" id="ka-chips" role="group" aria-label="Ebenen"></div>' +
      '<div class="ka-box" id="ka-box"><div class="ka-lade" id="ka-lade">Karte lädt …</div>' +
      '<div class="ka-knoepfe"><button type="button" data-ka="plus" aria-label="Hineinzoomen">+</button><button type="button" data-ka="minus" aria-label="Herauszoomen">−</button><button type="button" data-ka="de" aria-label="Ganz Deutschland">DE</button><button type="button" data-ka="bb" aria-label="Brandenburg">BB</button><button type="button" data-ka="ohv" aria-label="Oberhavel und Nachbarkreise, Einzelanlagen">OHV</button></div></div>' +
      '<div class="ka-legende" id="ka-legende"></div></section>' +
      '<section class="kachel st ka-sb" id="ka-sb" aria-live="polite"><p class="meta">Tippe auf eine Anlage, ein Bundesland, einen Pfeil oder eine Trasse.</p></section>' +
      '<section class="kachel st" id="ka-region"></section>' +
      '<section class="kachel st" id="ka-fluss"></section>' +
      '<section class="kachel st" id="ka-warn"></section>' +
      '<section class="kachel st" id="ka-quellen"></section>';
    chips(); legende();
    s.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-ka]"); if (!b || !svg) return;
      var k = b.getAttribute("data-ka");
      if (k === "plus") zoomUm(1.7); else if (k === "minus") zoomUm(1 / 1.7); else if (k === "de") passe(null); else if (k === "bb") passe("Brandenburg"); else if (k === "ohv") region();
    });
  }
  function chips() {
    var c = wurzel.querySelector("#ka-chips");
    c.innerHTML = EBENEN.map(function (e) { return '<button type="button" class="af-chip-btn" data-eb="' + e.k + '" aria-pressed="' + an[e.k] + '"><i style="background:' + e.f + '"></i>' + esc(e.t) + "</button>"; }).join("");
    c.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-eb]"); if (!b) return; var k = b.getAttribute("data-eb");
      an[k] = !an[k]; b.setAttribute("aria-pressed", an[k]); ebenenAnwenden(); A().log("bedienung", "Karte: " + k + (an[k] ? " an" : " aus"));
    });
  }
  function ebenenAnwenden() {
    if (svg) EBENEN.forEach(function (e) { var g = svg.querySelector('[data-grp="' + e.k + '"]'); if (g) g.classList.toggle("aus", !an[e.k]); });
    legende();
  }
  function legende() {
    var el = wurzel.querySelector("#ka-legende"); if (!el) return;
    var teile = [];
    if (an.flows) teile.push('<span><i style="background:#4fb3ff"></i>Import nach DE</span><span><i style="background:#ff7a2f"></i>Export aus DE</span>');
    if (an.wind) teile.push('<span><i class="pkt" style="background:#4fb3ff"></i>Wind</span>');
    if (an.kraft) teile.push('<span><i class="pkt" style="background:#c98b55"></i>Braunkohle</span><span><i class="pkt" style="background:#b3b9c4"></i>Steinkohle</span><span><i class="pkt" style="background:#ff9a3c"></i>Gas</span>');
    if (an.pv) teile.push('<span><i class="pkt" style="background:#ffd23f"></i>Solar</span>');
    if (an.speicher) teile.push('<span><i class="pkt" style="background:#3ddc84"></i>Speicher</span>');
    if (an.wasser) teile.push('<span><i class="pkt" style="background:#36c2e0"></i>Wasser</span><span><i class="pkt" style="background:#9bd650"></i>Biomasse</span>');
    if (an.dwd) teile.push('<span><i style="background:#ffd23f"></i>gelb–rot: Warnstufe</span>');
    teile.push('<span class="ka-gr">Punktgröße = Leistung, ab 10 MW</span>');
    el.innerHTML = teile.join("");
  }

  function el(n, a, p) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function zeichne() {
    var box = wurzel.querySelector("#ka-box");
    svg = el("svg", { viewBox: VB.x + " " + VB.y + " " + VB.w + " " + VB.h, class: "ka-svg", role: "img", "aria-label": "Karte von Deutschland mit Großanlagen, Grenzflüssen und Wetterwarnungen", preserveAspectRatio: "xMidYMid meet" });
    var defs = el("defs", {}, svg);
    [["i", "#4fb3ff"], ["e", "#ff7a2f"]].forEach(function (m) { var mk = el("marker", { id: "ka-pf-" + m[0], viewBox: "0 0 10 10", refX: 7, refY: 5, markerWidth: 3.6, markerHeight: 3.6, orient: "auto" }, defs); el("path", { d: "M0 0L10 5L0 10z", fill: m[1] }, mk); });
    for (var i = 1; i <= 4; i++) { var pt = el("pattern", { id: "ka-h" + i, width: 8, height: 8, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" }, defs); el("rect", { width: 8, height: 8, fill: STUFE_F[i], "fill-opacity": ".12" }, pt); el("line", { x1: 0, y1: 0, x2: 0, y2: 8, stroke: STUFE_F[i], "stroke-width": 2.4, "stroke-opacity": ".7" }, pt); }
    welt = el("g", { class: "ka-welt" }, svg);
    var gl = el("g", { class: "ka-laender" }, welt);
    geo.laender.forEach(function (l) {
      var p = el("path", { d: l.ringe.map(pfad).join(""), class: "ka-land" + (l.name === "Brandenburg" ? " bb" : ""), "data-sb": "land:" + l.name }, gl);
      laender[l.name] = { el: p, c: zentrum(l), ringe: l.ringe, stufe: 0 };
    });
    if (kreise) {
      kreisG = el("g", { class: "ka-kreise" }, welt);
      kreise.kreise.forEach(function (k) { el("path", { d: k.ringe.map(pfad).join(""), class: "ka-kreis" + (k.name === REGION ? " ohv" : ""), "pointer-events": "none" }, kreisG); var c = zentrum(k); var t = el("text", { x: c[0].toFixed(1), y: c[1].toFixed(1), class: "ka-kl", "text-anchor": "middle", "data-b": "9" }, kreisG); t.textContent = k.name === "Mecklenburgische Seenplatte" ? "Meckl. Seenplatte" : k.name; });
    }
    dwdG = el("g", { "data-grp": "dwd", class: "ka-dwd" }, welt);
    var gb = el("g", { class: "ka-lbl-g" }, welt);
    geo.laender.forEach(function (l) { var c = laender[l.name].c; var t = el("text", { x: c[0].toFixed(1), y: c[1].toFixed(1), class: "ka-lbl", "text-anchor": "middle", "data-b": "27" }, gb); t.textContent = KUERZEL[l.name] || l.name; labelEls.push(t); });
    var gh = el("g", { "data-grp": "hgue", class: "ka-hgue" }, welt);
    HGUE.forEach(function (h) {
      var d = h.pkt.map(function (p, i) { return (i ? "L" : "M") + px(p[0]).toFixed(1) + " " + py(p[1]).toFixed(1); }).join("");
      var g = el("g", { "data-sb": "hgue:" + h.id }, gh);
      el("path", { d: d, class: "ka-hg-hit", "data-b": "16" }, g);
      el("path", { d: d, class: "ka-hg " + (h.s === "in Betrieb" ? "in" : "bau"), "data-b": "2.6" }, g);
    });
    punkte();
    flowG = el("g", { "data-grp": "flows", class: "ka-flows" }, welt);
    box.insertBefore(svg, box.firstChild);
    svg.addEventListener("pointerdown", pDown); svg.addEventListener("pointermove", pMove); svg.addEventListener("pointerup", pUp); svg.addEventListener("pointercancel", pAb);
    svg.addEventListener("wheel", function (e) { e.preventDefault(); zoomUm(Math.exp(-e.deltaY * 0.0016), viewXY(e)); }, { passive: false });
    svg.addEventListener("dblclick", function (e) { zoomUm(2, viewXY(e)); });
    ebenenAnwenden(); anwenden();
  }
  function zentrum(l) {   // Flächenschwerpunkt des größten Rings
    var best = null, ba = 0;
    l.ringe.forEach(function (r) { var a = 0, cx = 0, cy = 0; for (var i = 0; i < r.length - 1; i++) { var x0 = px(r[i][0]), y0 = py(r[i][1]), x1 = px(r[i + 1][0]), y1 = py(r[i + 1][1]), c = x0 * y1 - x1 * y0; a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c; } a /= 2; if (a && Math.abs(a) > ba) { ba = Math.abs(a); best = [cx / (6 * a), cy / (6 * a)]; } });
    return best || [0, 0];
  }
  function punkte() {
    var KL = [[0, 30, 3.4], [30, 100, 5.4], [100, 300, 8.4], [300, 1e9, 13]], pfade = {};
    EBENEN.forEach(function (e) { if (e.k === "flows" || e.k === "hgue" || e.k === "dwd") return; punkteGrp[e.k] = el("g", { "data-grp": e.k, class: "ka-pkt" }, welt); });
    anl.anlagen.forEach(function (a) {
      var k = 0; for (var i = 0; i < KL.length; i++) if (a.mw >= KL[i][0] && a.mw < KL[i][1]) k = i;
      var key = (a.t || "sonst") + "|" + k + (a.inReg ? "|r" : ""); if (!pfade[key]) pfade[key] = { t: a.t, k: k, d: "", r: !!a.inReg };
      pfade[key].d += "M" + px(a.lo).toFixed(1) + " " + py(a.la).toFixed(1) + "h0";
    });
    Object.keys(pfade).map(function (k) { return pfade[k]; }).sort(function (a, b) { return a.k - b.k; }).forEach(function (p) {
      var ty = TYPEN[p.t] || TYPEN.sonst, grp = punkteGrp[ty.eb] || punkteGrp.kraft;
      if (p.r) { if (!grp._nat) grp._nat = el("g", { class: "ka-natreg" }, grp); grp = grp._nat; }
      el("path", { d: p.d, class: "ka-p", stroke: ty.f, "data-b": KL[p.k][2] }, grp);
    });
    // Einzelanlagen der Detailregion
    if (reg) {
      var KW = { w: [[0, 1500, 2.6], [1500, 3000, 3.6], [3000, 5000, 4.8], [5000, 1e9, 6.4]], p: [[0, 250, 2.4], [250, 1000, 3.4], [1000, 5000, 4.8], [5000, 1e9, 6.6]] }, dp = {};
      reg.anlagen.forEach(function (a) {
        var kl = KW[a.t], k = 0; for (var i = 0; i < kl.length; i++) if (a.kw >= kl[i][0] && a.kw < kl[i][1]) k = i;
        var key = a.t + k; if (!dp[key]) dp[key] = { t: a.t, b: kl[k][2], d: "" }; dp[key].d += "M" + a.x.toFixed(2) + " " + a.y.toFixed(2) + "h0";
      });
      ["w", "p"].forEach(function (t) {
        var grp = punkteGrp[t === "w" ? "wind" : "pv"], g = el("g", { class: "ka-det" }, grp);
        Object.keys(dp).filter(function (k) { return dp[k].t === t; }).sort().forEach(function (k) { el("path", { d: dp[k].d, class: "ka-p ka-pd", stroke: t === "w" ? "#4fb3ff" : "#ffd23f", "data-b": dp[k].b }, g); });
      });
    }
  }

  /* ---------- Live-Teil (Grenzflüsse, Unwetter, Auslastung) ---------- */
  function render() {
    if (!gebaut) return;
    var P = plus();
    mixNow = {}; inst = {};
    if (P && P.heute && P.heute.mix_jetzt) { var m = P.heute.mix_jetzt; ["erneuerbar", "fossil", "speicher"].forEach(function (g) { (m[g] || []).forEach(function (x) { mixNow[x.n] = x.mw; }); }); }
    if (P && P.installiert) Object.keys(P.installiert.gw).forEach(function (k) { inst[k] = P.installiert.gw[k].gw * 1000; });
    while (flowG.firstChild) flowG.removeChild(flowG.firstChild);
    var gf = P && P.grenzfluss && P.grenzfluss.laender;
    if (gf) Object.keys(NACHBAR).forEach(function (k) {
      var n = NACHBAR[k], d = gf[k]; if (!d) return;
      var imp = d.gw > 0, ax = px(n[1]), ay = py(n[2]), bx = px(n[3]), by = py(n[4]);
      var von = imp ? [ax, ay] : [bx, by], nach = imp ? [bx, by] : [ax, ay];
      var w = Math.max(2.2, Math.min(8, 2 + Math.abs(d.gw) * 1.5));
      var g = el("g", { class: "ka-fl " + (imp ? "imp" : "exp"), "data-sb": "fl:" + k }, flowG);
      var pd = "M" + von[0].toFixed(1) + " " + von[1].toFixed(1) + "L" + nach[0].toFixed(1) + " " + nach[1].toFixed(1);
      el("path", { d: pd, class: "ka-fl-hit", "data-b": "20" }, g);
      el("path", { d: pd, class: "ka-fl-l", "stroke-width": w, "data-b": w.toFixed(1), "marker-end": "url(#ka-pf-" + (imp ? "i" : "e") + ")" }, g);
      var t = el("text", { x: (ax + (ax < 300 ? -4 : 4)).toFixed(1), y: (ay + (ay < by ? -9 : 16)).toFixed(1), class: "ka-fl-t", "text-anchor": n[5] || (ax < 300 ? "start" : "end"), "data-b": "23" }, g);
      t.textContent = n[0] + " " + zahl(Math.abs(d.gw), 1) + " GW";
    });
    while (dwdG.firstChild) dwdG.removeChild(dwdG.firstChild);
    var dw = P && P.dwd && P.dwd.laender;
    geo.laender.forEach(function (l) {
      var st = dw && dw[l.name] ? dw[l.name].stufe : 0; laender[l.name].stufe = st;
      if (st >= 1) el("path", { d: l.ringe.map(pfad).join(""), class: "ka-dw s" + st, fill: "url(#ka-h" + Math.min(4, st) + ")", "pointer-events": "none" }, dwdG);
    });
    tabellen(); regionTabelle(); anwenden();
    var lade = wurzel.querySelector("#ka-lade"); if (lade) lade.remove();
    if (ausgewaehlt) steckbrief(ausgewaehlt, true);
  }
  /* ---------- Schätzung der Leistung jetzt (Einzelwerte sind nicht öffentlich) ---------- */
  function wetterZelle(a) {
    var P = plus(), w = P && P.region_wetter; if (!w) return null; var r = w.raster;
    var i = Math.max(0, Math.min(r.na - 1, Math.round((a.la - r.la0) / r.d))), j = Math.max(0, Math.min(r.no - 1, Math.round((a.lo - r.lo0) / r.d))), z = w.punkte[i * r.no + j];
    return z ? { v100: z[0], v120: z[1], ghi: z[2], t: z[3] } : null;
  }
  function schaetze(a) {
    var z = wetterZelle(a); if (!z) return null;
    if (a.t === "w") {
      if (z.v100 == null) return null;
      var nh = a.nh || 100, v = nh >= 100 ? z.v100 + ((z.v120 == null ? z.v100 : z.v120) - z.v100) * Math.min(nh - 100, 30) / 20 : z.v100 * Math.pow(nh / 100, 0.2);
      v = Math.max(0, v);
      var rd = a.rd || Math.sqrt(a.kw * 1000 / 300 / Math.PI) * 2, sp = a.kw * 1000 / (Math.PI * rd * rd / 4), vr = Math.max(8.5, Math.min(13.5, Math.cbrt(sp * 2 / (1.225 * 0.45))));
      var cf = v < 3 || v >= 25 ? 0 : v >= vr ? 1 : (v * v * v - 27) / (vr * vr * vr - 27);
      return { kw: a.kw * cf, cf: cf, v: v, vr: vr };
    }
    if (z.ghi == null) return null;
    var f = Math.max(0, z.ghi / 1000 * 0.82 * (1 - 0.004 * ((z.t == null ? 10 : z.t) + 0.03 * z.ghi - 25)));
    return { kw: a.kw * f, cf: f, ghi: z.ghi };
  }
  function kwText(k) { return k >= 1000 ? zahl(k / 1000, 1) + " MW" : zahl(k, 0) + " kW"; }
  function regionTabelle() {
    var box = wurzel.querySelector("#ka-region"); if (!box) return;
    if (!reg) { box.innerHTML = ""; return; }
    var rows = reg.meta.kreise.map(function (k) { return { k: k, wi: 0, wn: 0, wj: 0, pi: 0, pn: 0, pj: 0 }; }), je = {}; rows.forEach(function (r) { je[r.k] = r; });
    reg.anlagen.forEach(function (a) { var r = je[a.lk]; if (!r) return; var e = schaetze(a); if (a.t === "w") { r.wi += a.kw; r.wn++; if (e) r.wj += e.kw; } else { r.pi += a.kw; r.pn++; if (e) r.pj += e.kw; } });
    var S = rows.reduce(function (s, r) { for (var k in r) if (k !== "k") s[k] = (s[k] || 0) + r[k]; return s; }, {});
    var mw = function (kw) { return zahl(kw / 1000, kw < 10000 ? 1 : 0); }, pc = function (j, i) { return i ? zahl(j / i * 100, 0) + " %" : "–"; };
    var P = plus(), hz = A().daten.strom_50hertz, haveW = P && P.region_wetter;
    var bundW = mixNow["Wind an Land"] != null && inst["Wind onshore"] ? mixNow["Wind an Land"] / inst["Wind onshore"] : null, bundP = mixNow["Sonne"] != null && inst["Solar AC"] ? mixNow["Sonne"] / inst["Solar AC"] : null;
    var h50 = hz && hz.aktuell_mw;
    box.innerHTML = '<h3>Oberhavel und Nachbarkreise · Wind und Solar</h3><p class="meta" style="margin-top:0">' + zahl(reg.meta.wind) + " Windenergieanlagen und " + zahl(reg.meta.pv) + " PV-Anlagen ab 100 kW einzeln auf der Karte (Knopf OHV, ab Zoomstufe 3,4 sichtbar). Leistung „jetzt“ ist eine <b>Schätzung</b>.</p>" +
      '<div class="ka-scroll"><table class="ka-rt"><thead><tr><th>Kreis</th><th>Wind inst.</th><th>Wind jetzt</th><th>PV ≥100 kW</th><th>PV jetzt</th></tr></thead><tbody>' +
      rows.map(function (r) { return "<tr><td>" + esc(r.k) + "</td><td>" + mw(r.wi) + " MW<small>" + r.wn + " Anl.</small></td><td>" + (haveW ? mw(r.wj) + " MW<small>" + pc(r.wj, r.wi) + "</small>" : "–") + "</td><td>" + mw(r.pi) + " MW<small>" + r.pn + " Anl.</small></td><td>" + (haveW ? mw(r.pj) + " MW<small>" + pc(r.pj, r.pi) + "</small>" : "–") + "</td></tr>"; }).join("") +
      "<tr class=\"sum\"><td>Summe</td><td>" + mw(S.wi) + " MW<small>" + S.wn + " Anl.</small></td><td>" + (haveW ? mw(S.wj) + " MW<small>" + pc(S.wj, S.wi) + "</small>" : "–") + "</td><td>" + mw(S.pi) + " MW<small>" + S.pn + " Anl.</small></td><td>" + (haveW ? mw(S.pj) + " MW<small>" + pc(S.pj, S.pi) + "</small>" : "–") + "</td></tr></tbody></table></div>" +
      "<h4>Plausibilität</h4><p class=\"meta\" style=\"margin-top:0\">" + (haveW && S.wi ? "Wind: Region geschätzt " + pc(S.wj, S.wi) + " der installierten Leistung" + (bundW != null ? ", Deutschland gemessen " + zahl(bundW * 100, 0) + " %" : "") + (h50 && h50.wind_onshore != null ? "; Regelzone 50Hertz Ist-Einspeisung Wind " + zahl(h50.wind_onshore, 0) + " MW" : "") + ". " : "") +
      (haveW && S.pi ? "Solar: Region geschätzt " + pc(S.pj, S.pi) + (bundP != null ? ", Deutschland gemessen " + zahl(bundP * 100, 0) + " %" : "") + (h50 && h50.pv != null ? "; 50Hertz Ist-Einspeisung Solar " + zahl(h50.pv, 0) + " MW" : "") + ". " : "") +
      "Liegen Schätzung und Messung weit auseinander, ist das Wetter regional verschieden (Messwerte laufen bis zu etwa 1 h nach).</p>" +
      '<p class="meta">Rechnung: Wind = Standard-Leistungskurve (Einsatz ab 3 m/s, Nennwind aus Leistung und Rotorfläche) mit dem Wind in Nabenhöhe aus Open-Meteo (100/120 m) am nächsten 0,2°-Rasterpunkt; Solar = Leistung × Globalstrahlung × 0,82 mit Temperaturabzug, Ausrichtung nicht berücksichtigt. Echte Einzelwerte gibt es nicht öffentlich. PV unter 100 kW (meist Dach) wird nicht einzeln gezeigt, ' + zahl(Object.keys(reg.meta.pv_klein_zahl).reduce(function (s, k) { return s + reg.meta.pv_klein_zahl[k]; }, 0)) + " solche Anlagen in diesen Kreisen. Stand Wetter " + (haveW ? esc(P.region_wetter.zeit.slice(11, 16)) + " UTC" : "–") + ".</p>";
  }
  function tabellen() {
    var P = plus(), f = wurzel.querySelector("#ka-fluss"), w = wurzel.querySelector("#ka-warn"), q = wurzel.querySelector("#ka-quellen");
    var gf = P && P.grenzfluss;
    if (gf) {
      var rows = Object.keys(gf.laender).map(function (k) { return [(NACHBAR[k] || [k])[0], gf.laender[k].gw]; }).sort(function (a, b) { return Math.abs(b[1]) - Math.abs(a[1]); });
      var mx = Math.max.apply(null, rows.map(function (r) { return Math.abs(r[1]); }).concat([1]));
      f.innerHTML = '<h3>Grenzflüsse jetzt</h3><div class="ka-tab">' + rows.map(function (r) {
        var imp = r[1] > 0; return '<div class="ka-tz"><span>' + esc(r[0]) + '</span><span class="ka-bl"><b class="' + (imp ? "i" : "e") + '" style="width:' + (Math.abs(r[1]) / mx * 100).toFixed(0) + '%"></b></span><span class="ka-w ' + (imp ? "i" : "e") + '">' + (imp ? "Import " : "Export ") + zahl(Math.abs(r[1]), 1) + " GW</span></div>";
      }).join("") + '</div><p class="meta">Summe: ' + (gf.summe_gw > 0 ? "Netto-Import " : "Netto-Export ") + zahl(Math.abs(gf.summe_gw), 1) + " GW · physikalische Flüsse, Stand " + F().uhr(gf.ts * 1000) + " Uhr · Quelle Energy-Charts (Fraunhofer ISE), CC BY 4.0</p>";
    } else f.innerHTML = '<h3>Grenzflüsse jetzt</h3><p class="hint">Noch keine Daten (kommen beim nächsten Abruf).</p>';
    var dw = P && P.dwd;
    if (dw) {
      var zeilen = Object.keys(dw.laender).map(function (n) { return [n, dw.laender[n]]; }).filter(function (x) { return x[1].stufe >= 1; }).sort(function (a, b) { return b[1].stufe - a[1].stufe; });
      w.innerHTML = '<h3>Wetterwarnungen (DWD)</h3>' + (zeilen.length ? '<div class="ka-tab">' + zeilen.map(function (x) {
        return '<div class="ka-wz"><i style="background:' + STUFE_F[x[1].stufe] + '"></i><span><b>' + esc(x[0]) + "</b> · " + esc(STUFE_N[x[1].stufe]) + "<small>" + esc(x[1].warnungen.slice(0, 3).map(function (a) { return a.ereignis; }).filter(function (v, i, ar) { return v && ar.indexOf(v) === i; }).join(", ")) + (x[1].anzahl > 1 ? " · " + x[1].anzahl + " Meldungen" : "") + "</small></span></div>";
      }).join("") + "</div>" : '<p class="hint">Keine Warnungen an den abgefragten Punkten.</p>') + '<p class="meta">Höchste Stufe je Bundesland an 1–3 Abfragepunkten; die Warngebiete des DWD sind kleiner als die Länder. Quelle: Deutscher Wetterdienst über Bright Sky.</p>';
    } else w.innerHTML = '<h3>Wetterwarnungen (DWD)</h3><p class="hint">Noch keine Daten.</p>';
    var m = anl && anl.meta;
    q.innerHTML = '<h3>Über die Karte</h3><ul class="plain quellen"><li>' + (m ? "<strong>" + zahl(m.anzahl) + " Anlagen ab 10 MW</strong> (Stand " + esc(String(m.stand).slice(0, 10)) + ", monatlich erneuert): " + Object.keys(m.gw_je_typ).map(function (k) { return (TYPEN[k] ? TYPEN[k].n : k) + " " + zahl(m.gw_je_typ[k], 1) + " GW"; }).join(" · ") : "") + "</li>" +
      "<li><strong>Anlagen:</strong> Marktstammdatenregister der Bundesnetzagentur (dl-de/by-2-0). Windparks sind Einzelanlagen eines Parknamens, summiert. Kohle-, Gas- und Müllkraftwerke haben im Register keine Koordinaten; ihre Lage ist die Mitte von Postleitzahl bzw. Landkreis (GeoNames, CC BY 4.0) und deshalb ungefähr.</li>" +
      "<li><strong>Detailregion (Oberhavel, Ostprignitz-Ruppin, Havelland, Barnim, Uckermark, Mecklenburgische Seenplatte, Berlin):</strong> alle Windenergieanlagen und PV ab 100 kW aus dem Marktstammdatenregister; Kreisgrenzen BKG VG250; Wetter Open-Meteo (CC BY 4.0).</li>" +
      "<li><strong>Umrisse:</strong> © GeoBasis-DE / BKG, VG250 (dl-de/by-2-0), vereinfacht.</li>" +
      "<li><strong>Auslastung je Anlage</strong> ist <em>geschätzt</em>: bundesweite Einspeisung des Typs geteilt durch die installierte Leistung des Typs, mal Leistung der Anlage. Es gibt keine Einzelmessung.</li>" +
      "<li><strong>Gleichstrom-Trassen</strong> sind schematisch gezeichnet, nicht der genaue Verlauf.</li></ul>";
  }

  /* ---------- Steckbrief ---------- */
  function auslastung(a) {
    var ty = TYPEN[a.t]; if (!ty || !ty.e || !ty.inst || inst[ty.inst] == null || !plus() || !plus().heute) return null;
    var p = Math.min(1.2, (mixNow[ty.e] || 0) / inst[ty.inst]);
    return { p: p, mw: p * a.mw };
  }
  function steckbrief(auswahl, still) {
    ausgewaehlt = auswahl;
    var sb = wurzel.querySelector("#ka-sb"), h = "", P = plus();
    if (auswahl.art === "anlagen") {
      var l = auswahl.liste, a = l[0], summe = l.reduce(function (s, x) { return s + x.mw; }, 0);
      h = "<h3>" + esc(l.length > 1 ? l.length + " Anlagen an diesem Ort · " + zahl(summe, 0) + " MW" : (TYPEN[a.t] || TYPEN.sonst).n) + "</h3>";
      h += l.slice(0, 6).map(function (x) {
        var ty = TYPEN[x.t] || TYPEN.sonst, au = auslastung(x);
        return '<div class="ka-an"><i style="background:' + ty.f + '"></i><div><b>' + esc(x.n || ty.n) + " · " + zahl(x.mw, x.mw < 100 ? 1 : 0) + " MW</b><small>" + esc(ty.n) + (x.s ? " (" + esc(x.s) + ")" : "") + (x.k ? ", " + x.k + " Anlagen" : "") + " · " + esc([x.o, x.bl].filter(Boolean).join(", ")) + (x.j ? " · seit " + x.j : "") + (x.b ? " · " + esc(x.b) : "") + "</small>" +
          "<small>" + (au ? "Geschätzt jetzt ca. " + zahl(au.mw, au.mw < 100 ? 1 : 0) + " MW (" + zahl(au.p * 100, 0) + " % Auslastung, aus dem Bundesschnitt des Typs, keine Einzelmessung)" : "Auslastung nicht abschätzbar") + (x.g === 0 ? " · Lage ungefähr (Postleitzahl/Landkreis)" : "") + "</small></div></div>";
      }).join("") + (l.length > 6 ? '<p class="meta">… und ' + (l.length - 6) + " weitere.</p>" : "");
    } else if (auswahl.art === "detail") {
      var dl = auswahl.liste;
      h = "<h3>" + esc(dl.length > 1 ? dl.length + " Anlagen an dieser Stelle" : dl[0].t === "w" ? "Windenergieanlage" : "PV-Anlage") + "</h3>" + dl.slice(0, 5).map(function (x) {
        var e = schaetze(x), betr = reg.betreiber[x.b] || "", wind = x.t === "w", teile = [];
        if (wind) { if (x.h || x.ty) teile.push([x.h, x.ty].filter(Boolean).join(" ")); if (x.nh) teile.push("Nabenhöhe " + zahl(x.nh, 0) + " m"); if (x.rd) teile.push("Rotor " + zahl(x.rd, 0) + " m"); }
        else { if (x.art) teile.push(x.art); if (x.ma) teile.push(zahl(x.ma) + " Module (ca. " + zahl(x.kw * 1000 / x.ma, 0) + " W je Modul)"); if (x.au) teile.push("Ausrichtung " + x.au); if (x.fl) teile.push("Fläche " + zahl(x.fl) + " m²"); }
        return '<div class="ka-an"><i style="background:' + (wind ? "#4fb3ff" : "#ffd23f") + '"></i><div><b>' + esc(x.n || (wind ? "Windrad" : "PV-Anlage")) + " · " + kwText(x.kw) + "</b><small>" + esc([x.g, x.lk].filter(Boolean).join(", ")) + (x.j ? " · seit " + x.j : "") + (betr ? " · " + esc(betr) : "") + "</small>" + (teile.length ? "<small>" + esc(teile.join(" · ")) + "</small>" : "") +
          "<small>" + (e ? "<b style=\"color:var(--text)\">Geschätzt jetzt ca. " + kwText(e.kw) + "</b> (" + zahl(e.cf * 100, 0) + " %; " + (wind ? "Wind in Nabenhöhe " + zahl(e.v, 1) + " m/s" : "Einstrahlung " + zahl(e.ghi, 0) + " W/m²") + "). Schätzung aus Wetterdaten, keine Messung." : "Schätzung nicht möglich (Wetterdaten fehlen).") + "</small></div></div>";
      }).join("") + (dl.length > 5 ? '<p class="meta">… und ' + (dl.length - 5) + " weitere.</p>" : "");
    } else if (auswahl.art === "land") {
      var n = auswahl.id, info = P && P.dwd && P.dwd.laender[n], ar = anl.anlagen.filter(function (x) { return x.bl === n; }), je = {};
      ar.forEach(function (x) { je[x.t] = (je[x.t] || 0) + x.mw; });
      h = "<h3>" + esc(n) + "</h3><p>" + zahl(ar.length) + " Anlagen ab 10 MW, zusammen " + zahl(ar.reduce(function (s, x) { return s + x.mw; }, 0) / 1000, 1) + ' GW</p><p class="meta">' +
        Object.keys(je).sort(function (a, b) { return je[b] - je[a]; }).map(function (k) { return (TYPEN[k] ? TYPEN[k].n : k) + " " + zahl(je[k] / 1000, 1) + " GW"; }).join(" · ") + "</p>";
      if (info && info.warnungen.length) h += "<h4>Wetterwarnungen</h4>" + info.warnungen.slice(0, 4).map(function (e) { return '<div class="ka-wz"><i style="background:' + STUFE_F[e.stufe] + '"></i><span><b>' + esc(e.titel || e.ereignis) + "</b><small>" + esc((e.text || "").slice(0, 180)) + "</small></span></div>"; }).join("");
      else if (info) h += '<p class="meta">Keine Wetterwarnung an den abgefragten Punkten.</p>';
    } else if (auswahl.art === "fl") {
      var k = auswahl.id, d = P && P.grenzfluss && P.grenzfluss.laender[k], nn = NACHBAR[k];
      h = "<h3>" + esc(nn ? nn[0] : k) + "</h3>" + (d ? "<p><b>" + (d.gw > 0 ? "Import nach Deutschland " : "Export aus Deutschland ") + zahl(Math.abs(d.gw), 2) + ' GW</b></p><p class="meta">Mittel der letzten 24 h: ' + (d.mittel_24h_gw > 0 ? "Import " : "Export ") + zahl(Math.abs(d.mittel_24h_gw), 2) + " GW · Stand " + F().uhr(d.ts * 1000) + " Uhr. Physikalischer Fluss über die Grenzleitungen (Energy-Charts).</p>" : '<p class="hint">Keine Daten.</p>');
    } else if (auswahl.art === "hgue") {
      var hh = HGUE.filter(function (x) { return x.id === auswahl.id; })[0];
      h = "<h3>" + esc(hh.n) + " · " + esc(hh.s) + "</h3><p>" + esc(hh.t) + '</p><p class="meta">Gleichstrom-Verbindung (HGÜ) für den Nord-Süd-Transport. Verlauf auf der Karte schematisch.</p>';
    }
    if (h) sb.innerHTML = h;
    if (!still && !A().reduce) { sb.classList.remove("pop"); void sb.offsetWidth; sb.classList.add("pop"); }
    if (!still) { var r = sb.getBoundingClientRect(); if (r.bottom > window.innerHeight - 70 || r.top < 0) sb.scrollIntoView({ block: "nearest", behavior: A().reduce ? "auto" : "smooth" }); }
  }
  function markiere(x, y) {
    var m = svg.querySelector(".ka-mark"); if (m) m.remove();
    if (x == null) return;
    el("circle", { cx: x.toFixed(1), cy: y.toFixed(1), r: 9, class: "ka-mark", "data-b": "9" }, welt); anwenden();
  }

  /* ---------- Zoom und Verschieben ---------- */
  function anwenden() {
    if (!welt) return;
    welt.setAttribute("transform", "translate(" + T.tx.toFixed(2) + " " + T.ty.toFixed(2) + ") scale(" + T.s.toFixed(4) + ")");
    var k = Math.pow(T.s, .62);
    $$("[data-b]", svg).forEach(function (e) {
      var b = parseFloat(e.getAttribute("data-b"));
      if (e.tagName === "text") e.style.fontSize = (b / Math.pow(T.s, .85)).toFixed(2) + "px";
      else if (e.tagName === "circle") e.setAttribute("r", (b / k).toFixed(2));
      else e.setAttribute("stroke-width", (b / k).toFixed(2));
    });
    var neuDetail = !!reg && T.s >= DETAIL_AB;
    if (neuDetail !== detailAn) { detailAn = neuDetail; svg.classList.toggle("detail", detailAn); }
    svg.classList.toggle("kreise", T.s >= 2.4);
    var o = T.s > 1.9 ? 1 : (T.s > 1.2 ? .8 : .55);
    labelEls.forEach(function (t) { t.style.opacity = o; });
  }
  function klemme() {
    T.s = Math.max(1, Math.min(18, T.s));
    T.tx = Math.min(VB.x * (1 - T.s), Math.max((VB.x + VB.w) * (1 - T.s), T.tx));
    T.ty = Math.min(VB.y * (1 - T.s), Math.max((VB.y + VB.h) * (1 - T.s), T.ty));
  }
  function massstab() { var r = svg.getBoundingClientRect(), sc = Math.min(r.width / VB.w, r.height / VB.h); return { r: r, sc: sc, ox: (r.width - VB.w * sc) / 2, oy: (r.height - VB.h * sc) / 2 }; }
  function viewXY(e) { var m = massstab(); return [VB.x + (e.clientX - m.r.left - m.ox) / m.sc, VB.y + (e.clientY - m.r.top - m.oy) / m.sc]; }
  function zoomUm(f, c) {
    c = c || [VB.x + VB.w / 2, VB.y + VB.h / 2];
    var ns = Math.max(1, Math.min(18, T.s * f)), r = ns / T.s;
    T.tx = c[0] - (c[0] - T.tx) * r; T.ty = c[1] - (c[1] - T.ty) * r; T.s = ns; klemme(); anwenden();
  }
  function animiere(ziel) {
    var von = { s: T.s, tx: T.tx, ty: T.ty }, t0 = performance.now(), dauer = 520;
    if (A().reduce) { T.s = ziel.s; T.tx = ziel.tx; T.ty = ziel.ty; klemme(); anwenden(); return; }
    (function schritt(t) { var u = Math.min(1, (t - t0) / dauer), e = 1 - Math.pow(1 - u, 3); T.s = von.s + (ziel.s - von.s) * e; T.tx = von.tx + (ziel.tx - von.tx) * e; T.ty = von.ty + (ziel.ty - von.ty) * e; klemme(); anwenden(); if (u < 1) requestAnimationFrame(schritt); })(t0);
  }
  function passe(land) {
    var x0 = VB.x, y0 = VB.y, x1 = VB.x + VB.w, y1 = VB.y + VB.h;
    var ringeZiel = land && laender[land] ? laender[land].ringe : null;
    if (land === REGION && kreise) { ringeZiel = kreise.kreise.filter(function (k) { return k.name === REGION; })[0].ringe; }
    if (ringeZiel) {
      x0 = 1e9; y0 = 1e9; x1 = -1e9; y1 = -1e9;
      ringeZiel.forEach(function (r) { r.forEach(function (p) { x0 = Math.min(x0, px(p[0])); x1 = Math.max(x1, px(p[0])); y0 = Math.min(y0, py(p[1])); y1 = Math.max(y1, py(p[1])); }); });
      var f = land === REGION ? 1.0 : .12, rx = (x1 - x0) * f, ry = (y1 - y0) * f; x0 -= rx; x1 += rx; y0 -= ry; y1 += ry;
    }
    var s = Math.max(1, Math.min(18, Math.min(VB.w / (x1 - x0), VB.h / (y1 - y0))));
    var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, mx = VB.x + VB.w / 2, my = VB.y + VB.h / 2;
    animiere({ s: s, tx: mx - cx * s, ty: my - cy * s });
    A().log("bedienung", "Karte: " + (land || "Deutschland"));
  }
  function region() {
    if (!reg) { A().toast("Detaildaten der Region fehlen"); return; }
    an.wind = true; an.pv = true; chipsSync(); ebenenAnwenden(); passe(REGION); regionTabelle();
  }
  function chipsSync() { $$("[data-eb]", wurzel).forEach(function (b) { b.setAttribute("aria-pressed", an[b.getAttribute("data-eb")]); }); }
  var zeiger = {}, geste = null;
  function pDown(e) {
    try { svg.setPointerCapture(e.pointerId); } catch (x) { }
    zeiger[e.pointerId] = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, ziel: e.target };
    var ids = Object.keys(zeiger);
    if (ids.length === 2) { var a = zeiger[ids[0]], b = zeiger[ids[1]]; geste = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, s: T.s, tx: T.tx, ty: T.ty, mitte: viewXY({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }), bewegt: true }; }
    else geste = { bewegt: false };
  }
  function pMove(e) {
    var p = zeiger[e.pointerId]; if (!p || !geste) return;
    var ids = Object.keys(zeiger);
    if (ids.length === 2 && geste.d) {
      p.x = e.clientX; p.y = e.clientY; var a = zeiger[ids[0]], b = zeiger[ids[1]], d = Math.hypot(a.x - b.x, a.y - b.y);
      var ns = Math.max(1, Math.min(18, geste.s * d / geste.d)), c = geste.mitte, r = ns / geste.s, jetzt = viewXY({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 });
      T.s = ns; T.tx = jetzt[0] - (c[0] - geste.tx) * r; T.ty = jetzt[1] - (c[1] - geste.ty) * r; klemme(); anwenden(); return;
    }
    if (ids.length === 1) {
      if (!geste.bewegt && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 7) return;
      geste.bewegt = true; svg.classList.add("zieht");
      var m = massstab(); T.tx += (e.clientX - p.x) / m.sc; T.ty += (e.clientY - p.y) / m.sc; p.x = e.clientX; p.y = e.clientY; klemme(); anwenden();
    }
  }
  function pUp(e) {
    var p = zeiger[e.pointerId]; delete zeiger[e.pointerId];
    var ids = Object.keys(zeiger);
    if (ids.length === 1) { var q = zeiger[ids[0]]; q.x0 = q.x; q.y0 = q.y; geste = { bewegt: true }; return; }
    svg.classList.remove("zieht");
    var war = geste; geste = null;
    if (!p || ids.length || !war || war.bewegt) return;
    tippen(e, p.ziel);
  }
  function pAb(e) { delete zeiger[e.pointerId]; geste = null; svg.classList.remove("zieht"); }
  function tippen(e, ziel) {
    var v = viewXY(e), m = massstab(), mx = (v[0] - T.tx) / T.s, my = (v[1] - T.ty) / T.s, rad = 14 / m.sc / T.s, treffer = [], bestD = 1e9, best = null;
    if (detailAn && reg) {
      var dt = [], db = null, dd = 1e9;
      reg.anlagen.forEach(function (a) {
        if (!an[a.t === "w" ? "wind" : "pv"]) return;
        var d = Math.hypot(a.x - mx, a.y - my); if (d < rad) { dt.push(a); if (d < dd) { dd = d; db = a; } }
      });
      if (db) { var near = dt.filter(function (a) { return Math.hypot(a.x - db.x, a.y - db.y) < rad * .45; }).sort(function (a, b) { return b.kw - a.kw; }); markiere(db.x, db.y); steckbrief({ art: "detail", liste: near.length ? near : [db] }); A().log("bedienung", "Karte: Einzelanlage " + (db.n || db.t)); return; }
    }
    anl.anlagen.forEach(function (a) {
      var ty = TYPEN[a.t] || TYPEN.sonst; if (!an[ty.eb]) return;
      if (detailAn && a.inReg) return;
      var d = Math.hypot(px(a.lo) - mx, py(a.la) - my); if (d < rad) { treffer.push(a); if (d < bestD) { bestD = d; best = a; } }
    });
    if (best) {
      var bx = px(best.lo), by = py(best.la);
      var ort = treffer.filter(function (a) { return Math.hypot(px(a.lo) - bx, py(a.la) - by) < rad * .7; }).sort(function (a, b) { return b.mw - a.mw; });
      markiere(bx, by); steckbrief({ art: "anlagen", liste: ort }); A().log("bedienung", "Karte: Anlage " + (best.n || best.t)); return;
    }
    var t = ziel && ziel.closest ? ziel.closest("[data-sb]") : null;
    if (t) { var s = t.getAttribute("data-sb").split(":"); markiere(); steckbrief({ art: s[0], id: s.slice(1).join(":") }); A().log("bedienung", "Karte: " + t.getAttribute("data-sb")); }
  }

  window.Karte = {
    bauen: bauen,
    laden: function () {
      if (!wurzel) return Promise.resolve();
      return Promise.all([laden(), A().sicher(["strom_plus", "strom_50hertz"])]).then(function () {
        if (!gebaut) { zeichne(); gebaut = true; if (document.body.classList.contains("scope-bb")) setTimeout(function () { passe("Brandenburg"); }, 300); }
        render();
      }).catch(function (e) {
        A().log("fehler", "Karte laden: " + e.message);
        var l = wurzel.querySelector("#ka-lade"); if (l) l.textContent = "Karte konnte nicht geladen werden (" + e.message + "). Später erneut versuchen.";
      });
    },
    render: render,
    scope: function (sc) { if (gebaut) passe(sc === "bb" ? "Brandenburg" : null); }
  };
})();
