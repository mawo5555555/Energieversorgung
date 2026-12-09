/* Energie Brandenburg · Treffsicherheit der Gasprognose (Ergebnis von scripts/pruefschleife.py). */
(function () {
  "use strict";
  var F = window.Fmt, $ = F.$, esc = F.esc, zahl = F.zahl;
  function A() { return window.EnergieApp; }
  var datum = function (s) { return s ? new Date(s + "T12:00:00").toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" }) : "–"; };
  var NAMEN = { sigma_neu: "Bandbreite (Winter-Modell)", sigma_alt: "Bandbreite (Sommer/Herbst-Modell)", faktor: "Faktor für die Entnahme" };
  function tabelle(k) {
    return '<table class="tabelle"><tr><th>nach</th><th>Fehler</th><th>Richtung</th><th>Vergleiche</th></tr>' + ["3", "7", "14", "30"].map(function (h) {
      var x = k[h] || { n: 0 };
      if (!x.n) return "<tr><td>" + h + ' Tagen</td><td colspan="3">noch keine</td></tr>';
      var r = Math.abs(x.bias) < 0.15 ? "ausgeglichen" : zahl(Math.abs(x.bias), 1) + (x.bias > 0 ? " zu hoch" : " zu tief");
      return "<tr><td>" + h + " Tagen</td><td>" + zahl(x.mae, 1) + " P.</td><td>" + r + "</td><td>" + x.n + "</td></tr>";
    }).join("") + "</table>";
  }
  function bau(el, P, K) {
    if (!P) { el.innerHTML = '<section class="kachel"><p class="leer">Noch keine Prüfergebnisse. Die Prüfung läuft einmal täglich beim Datenabruf.</p></section>'; return; }
    var neu = P.seit_modell_11 || {}, n7 = (neu["7"] || {}).n || 0, genug = P.unabhaengig >= P.noetig, q = P.band && P.band.trefferquote;
    var verlauf = (P.verlauf || []).filter(function (x) { return x.mae7 != null; });
    el.innerHTML =
      '<section class="kachel"><div class="hero-kopf"><span class="hero-ueber">Aktuelles Prognosemodell</span><span class="ampel ' + (genug ? "gruen" : "grau") + '"><b aria-hidden="true">' + (genug ? "✓" : "…") + "</b>" + (genug ? "auswertbar" : "noch zu wenig Daten") + "</span></div>" +
      (n7 ? '<div class="gross">' + zahl(neu["7"].mae, 1) + "<small>Punkte Fehler nach 7 Tagen</small></div>" : '<p style="font-size:17px;margin:10px 0 4px">Noch zu wenig Daten: das aktuelle Modell läuft erst seit Kurzem.</p>') +
      '<div class="balken"><i style="transform:scaleX(' + Math.min(1, P.unabhaengig / P.noetig) + ')"></i></div><p class="meta">' + P.unabhaengig + " von " + P.noetig + " unabhängigen Vergleichen, die vor einer Selbstkorrektur nötig sind. Stand " + datum(P.datum) + ".</p></section>" +
      '<section class="kachel"><h3>Fehler seit dem aktuellen Modell</h3>' + tabelle(neu) + '<p class="meta">Punkte = Prozentpunkte Speicherfüllstand. "Zu hoch" heißt: vorhergesagt war mehr Gas, als dann im Speicher war.</p></section>' +
      '<section class="kachel"><h3>Trefferquote des Unsicherheitsbands</h3>' + (q == null ? '<p class="leer">Noch zu wenig Daten.</p>' : '<div class="gross">' + zahl(q * 100) + "<small>% im Band (" + P.band.n + " Vergleiche)</small></div>") + '<p class="meta">Soll sind etwa 80 %: so oft sollte der echte Füllstand zwischen P10 und P90 liegen.</p></section>' +
      (verlauf.length > 2 ? '<section class="kachel"><h3>Fehler nach 7 Tagen im Zeitverlauf</h3><div id="t-chart"></div></section>' : "") +
      '<section class="kachel"><h3>Selbstkorrektur</h3><dl class="kv"><dt>Nächste Prüfung</dt><dd>' + datum(P.naechste_pruefung) + "</dd><dt>Faktor für die Entnahme</dt><dd>" + (K ? zahl(K.faktor, 3) : "–") + "</dd><dt>Bandbreite Winter / sonst</dt><dd>" + (K ? zahl(K.sigma_neu, 3) + " / " + zahl(K.sigma_alt, 3) : "–") + "</dd></dl>" +
      "<h3 style=\"margin-top:16px\">Letzte Anpassungen</h3>" + (K && K.protokoll && K.protokoll.length ? K.protokoll.slice(-8).reverse().map(function (p) { return '<div class="ort"><b>' + esc(NAMEN[p.was] || p.was) + ": " + zahl(p.alt, 3) + " auf " + zahl(p.neu, 3) + '</b><p class="meta">' + datum(p.datum) + " · " + esc(p.grund) + "</p></div>"; }).join("") : '<p class="meta">Bisher wurde nichts verändert.</p>') +
      (K && K.pruefungen && K.pruefungen.length ? "<details><summary>Letzte Prüfungen</summary>" + K.pruefungen.slice(-5).reverse().map(function (p) { return '<div class="ort"><b>' + datum(p.datum) + '</b><p class="meta">' + p.ergebnis.map(esc).join(" · ") + "</p></div>"; }).join("") + "</details>" : "") + "</section>" +
      '<section class="kachel"><h3>Alle gespeicherten Vorhersagen</h3>' + tabelle(P.alle || {}) + '<p class="meta">Enthält auch das Vorgängermodell, nur zum Einordnen. Es fließt nicht in die Selbstkorrektur ein.</p></section>' +
      '<p class="meta">So funktioniert es: Jeden Tag werden frühere Vorhersagen mit dem gemeldeten Füllstand (GIE AGSI+) verglichen. Höchstens alle 14 Tage darf die Rechnung sich selbst nachstellen: die Bandbreite um höchstens 10 %, die Entnahme um höchstens 3 % (insgesamt 0,90 bis 1,10), und die Entnahme nur, wenn die Rückrechnung über frühere Winter dadurch nicht schlechter wird.</p>';
    var c = $("#t-chart", el);
    if (c) {
      var pts = verlauf.map(function (x) { return [Date.parse(x.datum + "T12:00:00"), x.mae7]; });
      var mx = Math.max(2, Math.max.apply(null, pts.map(function (p) { return p[1]; })) * 1.15);
      window.Diagramm(c, { x0: pts[0][0], x1: pts[pts.length - 1][0], y0: 0, y1: mx, hoehe: 160, titel: "Fehler nach 7 Tagen", linien: [{ y: 1.5, klasse: "l-gelb", text: "Eingriffsgrenze 1,5" }], serien: [{ farbe: "#4fb3ff", pts: pts, punkte: true, breite: 2 }] });
    }
  }
  var el = null;
  function laden() { var mein = el; A().sicher(["pruefschleife", "kalibrierung"]).then(function () { if (mein && el === mein) bau(el, A().daten.pruefschleife, A().daten.kalibrierung); }); }
  window.Sichten.treffsicherheit = {
    titel: "Treffsicherheit",
    auf: function (ziel) { el = document.createElement("div"); el.className = "sicht"; ziel.appendChild(el); laden(); },
    breite: function () { if (el) bau(el, A().daten.pruefschleife, A().daten.kalibrierung); },
    zu: function () { el = null; }
  };
})();
