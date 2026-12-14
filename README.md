# Energie Brandenburg

Web-App mit Gasspeichern, LNG- und Pipeline-Importen, Strom, Netzfrequenz, Kraftstoffpreisen, Rohöl, Wetter und einer Vorausschau zur Gasspeicher-Reichweite.

## So funktioniert es

- `index.html`, `app.js`, `style.css`: die Seite (reines HTML/JS, keine Abhängigkeiten). Sie liest nur `data/*.json`.
- `scripts/fetch_data.py`: holt die Daten aus den Quellen und schreibt `data/*.json`. Fällt eine Quelle aus, bleibt der letzte gute Stand und es wird ein Fehler vermerkt.
- `.github/workflows/daten.yml`: startet das Skript alle 15 Minuten (GitHub kann das verzögern) und speichert Änderungen im Repository.
- `scripts/lage_plus.py` (Teil von `fetch_data.py`, stündlich) schreibt `data/strom_plus.json`; `scripts/anlagen_mastr.py` und `.github/workflows/anlagen.yml` holen monatlich `data/anlagen.json`; `scripts/geo_laender.py` erzeugt einmalig `data/karte_laender.json`.
- `config/`: Messpunkte (ENTSOG), Brandenburger Speicher (EIC-Codes), Suchzentren für Tankstellen.

## Einrichtung

1. GitHub Pages einschalten (Settings → Pages → Branch `main`, Ordner `/`).
2. Unter Settings → Secrets and variables → Actions diese Secrets anlegen:
   - `GIE_API_KEY` (kostenlos auf https://agsi.gie.eu/account), für Gasspeicher und LNG
   - `TANKERKOENIG_API_KEY` (kostenlos auf https://creativecommons.tankerkoenig.de), für Kraftstoffpreise
3. Unter Actions den Workflow „Daten abrufen“ einmal manuell starten (Run workflow).

Ohne die Schlüssel laufen Strom, Netzfrequenz, Pipelines und LNG trotzdem; die anderen Kacheln zeigen einen Hinweis.

## Quellen und Lizenzen

- Gasspeicher: GIE AGSI+ (Quellenangabe Pflicht)
- Pipelines und LNG-Einspeisung: ENTSOG Transparency Platform
- Strom: Bundesnetzagentur | SMARD.de, CC BY 4.0
- Netzfrequenz: netzfrequenz.info (inoffiziell, nur Momentwert)
- Kraftstoff: Tankerkönig.de, CC BY 4.0
- Rohöl: stooq.com (verzögert)
- Stromkarte (v1.5.0): Energy-Charts/Fraunhofer ISE (CC BY 4.0), Marktstammdatenregister der Bundesnetzagentur (dl-de/by-2-0), Umrisse © GeoBasis-DE / BKG VG250 (dl-de/by-2-0), GeoNames-Postleitzahlen (CC BY 4.0), Deutscher Wetterdienst über Bright Sky, StromGedacht (TransnetBW)

Alle Angaben ohne Gewähr.
