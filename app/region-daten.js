/* Energie Brandenburg · Vorsorge-Checkliste, Regionsfazit und Ereignisse.
 * Übernommen aus dem Blackout-Kieker (eigene Recherche, Stand 28.11.2026). "unbestätigt" = nur eine Quelle oder nicht geprüft. */
(function () {
"use strict";
const EBENEN = {
  ohv: { name: 'Oberhavel', zentrum: [52.754, 13.237], zoom: 10,
    fazit: ['Netzbetreiber überwiegend E.DIS Netz, in Oranienburg die Stadtwerke.', 'Belegte Ausfallzahlen für den Kreis fehlen; SAIDI für E.DIS nicht ermittelt.', 'Kreis plant 20 Katastrophenschutz-Leuchttürme (unbestätigt); Standortliste nicht veröffentlicht.', 'Neues Umspannwerk Oranienburg-Nord: fertig Ende 2027 oder Anfang 2028.'] },
  bb: { name: 'Brandenburg', zentrum: [52.45, 13.4], zoom: 8,
    fazit: ['Erneuerbare 2025: 54,9 % der Einspeisung, Wind 33,8 %.', 'Land baut rund 300 Anlaufstellen („Leuchttürme“) für lange Stromausfälle.', 'Brandanschlag Tesla Grünheide 2024: Werk ca. 6 Tage ohne Strom.', 'SAIDI Brandenburg nicht ermittelt (Statista: „deutlich über 20 Minuten“, unbestätigt).'] },
  de: { name: 'Deutschland', zentrum: [51.2, 10.4], zoom: 6,
    fazit: ['Kurze lokale Ausfälle sind normal: SAIDI 2024 rund 11,7 Minuten je Kunde.', 'Mehrtägige regionale Ausfälle durch Brandanschläge: Berlin 2025 und Januar 2026.', 'Großflächiger, langer Blackout: in den Quellen keiner für Deutschland dokumentiert (eigene Einordnung: sehr selten).', 'Europa zeigt, dass Großstörungen möglich sind (Iberien 2025, 2021, 2006).'] },
};
const EREIGNISSE = [
  { ort: 'Velten', lat: 52.692, lon: 13.176, ebene: 'ohv', art: 'ausfall', titel: 'Stromausfall Velten', text: 'ca. 2.200 Haushalte, zwei Kurzschlüsse. Datum widersprüchlich (2026 oder unklar).', beleg: 'unbestätigt' },
  { ort: 'Oranienburg', lat: 52.754, lon: 13.237, ebene: 'ohv', art: 'netz', titel: 'Umspannwerk Oranienburg-Nord (im Bau)', text: 'Stadtwerke Oranienburg; Baustart Ende März 2026, fertig Ende 2027/Anfang 2028. Investition 34,5 Mio. € (unbestätigt). Genauer Standort nicht ermittelt, Punkt = Ortsmitte.', beleg: 'belegt (Termine), Kosten unbestätigt' },
  { ort: 'Oranienburg', lat: 52.745, lon: 13.255, ebene: 'ohv', art: 'hilfe', titel: 'TAZ Oranienburg (Leuchtturm)', text: 'Ausbildungszentrum, gilt als Leuchtturm. Genauer Standort nicht geprüft, Punkt ungefähr.', beleg: 'unbestätigt' },
  { ort: 'Zehdenick', lat: 52.98, lon: 13.333, ebene: 'ohv', art: 'netz', titel: 'Umspannwerk Gransee in Zehdenick', text: 'Endpunkt der Ostsee-Havel-Leitung (50Hertz, Lubmin–Malchow). Bau ab 2027, Betrieb um 2037 (unbestätigt). Punkt = Ortsmitte.', beleg: 'belegt (Trasse), Termine unbestätigt' },
  { ort: 'Gransee', lat: 53.007, lon: 13.158, ebene: 'ohv', art: 'sturm', titel: 'Sturm Xavier, Oktober 2017', text: 'Ein Todesfall bei Gransee. Betroffene Haushalte nicht ermittelt.', beleg: 'unbestätigt' },
  { ort: 'Hennigsdorf', lat: 52.637, lon: 13.204, ebene: 'ohv', art: 'netz', titel: '380-kV-Umspannwerk Hennigsdorf (50Hertz)', text: 'Status und Netzbetreiber der Stadt nicht ermittelt. Punkt = Ortsmitte.', beleg: 'unbestätigt' },
  { ort: 'Falkensee (Havelland)', lat: 52.56, lon: 13.093, ebene: 'ohv', art: 'ausfall', titel: 'Stromausfall Falkensee, 08.10.2026', text: 'Nachbarkreis Havelland, nicht Oberhavel.', beleg: 'unbestätigt' },
  { ort: 'Grünheide', lat: 52.393, lon: 13.79, ebene: 'bb', art: 'anschlag', titel: 'Brandanschlag Tesla Grünheide, 05.03.2024', text: 'Anschlag auf Strommast; Werk ca. 6 Tage ohne Strom, Wiederversorgung 11.03.2024 20:45 durch E.DIS. Mast-Standort widersprüchlich (Steinfurt/Freienbrink vs. Gosen-Neu Zittau), Punkt = Werk.', beleg: 'belegt' },
  { ort: 'Mirow (MV)', lat: 53.276, lon: 12.81, ebene: 'bb', art: 'sturm', titel: 'Sturm Xavier 2017: Mirow/Wesenberg', text: 'Bis 24 h ohne Strom. Liegt in Mecklenburg-Vorpommern, knapp nördlich von Oberhavel.', beleg: 'unbestätigt' },
  { ort: 'Berlin-Köpenick', lat: 52.437, lon: 13.58, ebene: 'bb', art: 'ausfall', titel: 'Berlin-Köpenick, 19.02.2019', text: '34.000 Kunden, ca. 30–31 h. Kabel bei Bauarbeiten (Salvador-Allende-Brücke) beschädigt; Details widersprüchlich.', beleg: 'belegt (Umfang), Ursache unbestätigt' },
  { ort: 'Berlin-Johannisthal', lat: 52.44, lon: 13.51, ebene: 'bb', art: 'anschlag', titel: 'Brandanschlag Johannisthal/Adlershof, 09.09.2025', text: 'Fast 50.000 Kunden, bis 11.09.2025 (teils rund 60 h). Zwei Hochspannungsmasten.', beleg: 'teils unbestätigt (Recherchedateien widersprechen sich)' },
  { ort: 'Berlin-Südwest', lat: 52.42, lon: 13.25, ebene: 'bb', art: 'anschlag', titel: 'Brandanschlag Berlin-Südwest, 03.01.2026', text: '45.400 Haushalte, 2.200 Gewerbekunden; Vollversorgung um Tag 5. Kabelbrücke über den Teltowkanal; Punkt ungefähr.', beleg: 'belegt' },
  { ort: 'Emsland (Conneforde–Diele)', lat: 53.12, lon: 7.31, ebene: 'de', art: 'kaskade', titel: 'UCTE-Störung, 04.11.2006', text: 'Abschaltung der Leitung Conneforde–Diele für ein Schiff der Meyer Werft; europaweite Störung. Betroffene widersprüchlich (unbestätigt). Punkt ungefähr.', beleg: 'belegt (Ablauf)' },
];
const CHECKLISTE = [
  { id: 'wasser', text: 'Trinkwasser: 2 Liter pro Person und Tag (davon 0,5 l zum Kochen)', beleg: 'belegt', menge: (p) => `3 Tage: ${p * 6} l · 10 Tage: ${p * 20} l` },
  { id: 'essen3', text: 'Lebensmittel für mindestens 3 Tage (Einstieg)', beleg: 'belegt' },
  { id: 'essen10', text: 'Lebensmittel möglichst für 10 Tage (Ziel)', beleg: 'belegt', menge: (p) => `je 10 Tage: Getreide ${(3.5 * p).toFixed(1).replace('.', ',')} kg, Gemüse/Hülsenfrüchte ${(4 * p).toFixed(1).replace('.', ',')} kg, Obst/Nüsse ${(2.4 * p).toFixed(1).replace('.', ',')} kg (Mengen unbestätigt)` },
  { id: 'kuehl', text: 'Lebensmittel, die keine Kühlung brauchen', beleg: 'unbestätigt' },
  { id: 'medis', text: 'Regelmäßige Medikamente: Vorrat für mindestens 10 Tage', beleg: 'unbestätigt' },
  { id: 'warnapp', text: 'Warn-Apps NINA und KATWARN installieren und Oberhavel einstellen', beleg: 'unbestätigt' },
  { id: 'leucht', text: 'Nächste Anlaufstelle („Leuchtturm“) herausfinden – Liste für Oberhavel noch nicht veröffentlicht', beleg: 'unbestätigt' },
  { id: 'radio', text: 'Radio mit Batterie oder Kurbel, Ersatzbatterien', beleg: 'unbestätigt', hinweis: 'üblicher Ratgeber-Punkt, in der Recherche nicht geprüft' },
  { id: 'licht', text: 'Taschenlampe/Stirnlampe, Ersatzbatterien', beleg: 'unbestätigt', hinweis: 'üblicher Ratgeber-Punkt, in der Recherche nicht geprüft' },
  { id: 'bargeld', text: 'Etwas Bargeld (Kartenzahlung fällt ohne Strom aus)', beleg: 'unbestätigt', hinweis: 'in der Recherche nicht geprüft' },
  { id: 'kochen', text: 'Kochmöglichkeit ohne Strom (sicher, nur draußen oder geeignet)', beleg: 'unbestätigt', hinweis: 'in der Recherche nicht geprüft' },
  { id: 'notfallnr', text: 'Störungsnummer E.DIS notieren: 03361 7332333', beleg: 'unbestätigt', hinweis: 'nur Drittseite' },
];
window.RegionDaten = { EBENEN: EBENEN, EREIGNISSE: EREIGNISSE, CHECKLISTE: CHECKLISTE };
})();
