/* Energie Brandenburg · Gemeinsame Schwellen (v1.5.0). EINE Stelle für alle Seiten:
 * Netzfrequenz (gelb ab 100, rot ab 200 mHz Abweichung), Alter von Momentwerten, Gültigkeit von Datenständen. */
(function () {
  "use strict";
  var MIN = 60e3, STD = 3600e3;
  var S = {
    freq: { gelb: 100, rot: 200, maxAlter: 15 * MIN },      // mHz Abweichung von 50 Hz; Einzelwert nach 15 min nicht mehr bewerten
    ausfallVeraltet: 40 * MIN,                                // Lagebild (stromausfall.json) gilt als veraltet
    gasGueltig: 96 * STD,                                     // Gastag + Verzug von AGSI
    residual: { gelbMw: 60000, gelbAnteil: 10 }               // Dunkelflaute: Residuallast-Spitze > 60 GW oder Wind+PV < 10 % der Last
  };
  /* mHz → "gruen" | "gelb" | "rot" | "grau" */
  S.freqStufe = function (mhz) { return mhz == null || !isFinite(mhz) ? "grau" : mhz >= S.freq.rot ? "rot" : mhz >= S.freq.gelb ? "gelb" : "gruen"; };
  S.freqAbw = function (hz) { return hz == null || !isFinite(hz) ? null : Math.round(Math.abs(hz - 50) * 1000); };
  /* Zeitpunkt (ms) des Frequenz-Einzelwerts aus frequenz.json; ältere Dateien: Abrufstand */
  S.freqZeit = function (fq) {
    if (!fq) return null;
    if (fq.hz_zeit_ts) return fq.hz_zeit_ts * 1000;
    var t = Date.parse(fq.hz_zeit || fq.stand); return isFinite(t) ? t : null;
  };
  S.freqFrisch = function (fq) { var t = S.freqZeit(fq); return t != null && Date.now() - t <= S.freq.maxAlter; };
  /* Stufe für den Einzelwert aus frequenz.json: "grau", wenn älter als 15 min */
  S.freqStufeDatei = function (fq) { return fq && fq.hz != null && S.freqFrisch(fq) ? S.freqStufe(S.freqAbw(fq.hz)) : "grau"; };
  S.uhrzeit = function (ms) { return ms == null ? "–" : new Date(ms).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }); };
  window.Schwellen = S;
})();
