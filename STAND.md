---
projekt: Energie Brandenburg (Web-App)
status: läuft
prioritaet: 2
version: app v1.5.0 live (gepusht 14.12.), Modell v11
naechster_schritt: Nutzer sieht lokale Testadresse http://127.0.0.1:8771/app/index.html (Mac: python3 -m http.server 8771 im Repo-Ordner) → OK → Push (Ordner data/anlagen.json, anlagen_region.json, karte_laender.json, karte_kreise.json, strom_plus.json, scripts, anlagen.yml mit) → ersten GitHub-Lauf prüfen (strom_plus, DWD-Abruf) + Workflow „Anlagenliste“ einmal starten; iPhone-Test Karte; ENTSO-E-Token; später Netztransparenz
wartet_auf: HA-Token auf iPhone (ENTSO-E erledigt 14.12.)
chat: 🆕 ⚡ Energie-App: Stromnetz-Karte
zuletzt: 2026-12-14
---

# Energie Brandenburg (Web-App) – Stand

## 14.12.2026 ENTSO-E-Token live
Ticket #9483840 gelöst, Token als GitHub-Secret ENTSOE_TOKEN im Repo Energieversorgung gesetzt. Lauf grün: Quelle `entsoe` ok (11 Länder, ca. 150 s Laufzeit), DE aktuell 989 MW ungeplant ausgefallen (8 Blöcke). Vorsicht: handgestartete Läufe von ausfall.yml kollidieren mit dem 15-min-Takt aus Home Assistant (Merge-Konflikt, Lauf #114 verworfen); lieber den Takt abwarten.

## 14.12.2026 Feinschliff
- DWD-Warn-Schraffur auf der Karte auf halbe Stärke (app.css). iPhone-Test über WLAN-Server http://192.168.1.176:8772/app/index.html#karte; wartet auf Push-OK.

## 13.12.2026 (nachts) Detailregion Oberhavel + Nachbarkreise (lokal, nicht gepusht)
- Knopf „OHV“ auf der Karte zoomt auf die Region; ab Zoom 3,4 einzeln 1.705 Windanlagen + 2.903 PV ≥100 kW (data/anlagen_region.json, MaStR, Skript anlagen_region.py, im Workflow anlagen.yml monatlich). Kreisgrenzen data/karte_kreise.json (BKG VG250).
- Steckbrief: Name, Betreiber, Leistung, Inbetriebnahme, Typ/Nabenhöhe/Rotor. „Geschätzt jetzt“ = Leistungskurve + Open-Meteo-Wind (Schätzung, gekennzeichnet); Kreis-Tabelle `#ka-region` mit Summen und Plausibilität gegen 50Hertz-Messung.
- Getestet am iPhone-Format (375×812): Tippen auf Anlage, Steckbrief, Tabelle ok. Noch offen: Push nach OK, Workflow „Anlagenliste“ starten.

## 13.12.2026 (nachts) v1.5.0 lokal fertig: StromLive-Übernahme B1–B4 (nicht gepusht)
- **B1 Stromkarte** (eigene Seite `#karte`, Tab „Strom“ bleibt aktiv; Einstieg über Strom-Reiter und Lage-Kopf): `app/karte.js`, SVG Deutschland (BKG VG250 per `scripts/geo_laender.py` → `data/karte_laender.json`, 47 kB), Brandenburg hervorgehoben, 4.343 Anlagen ab 10 MW (`scripts/anlagen_mastr.py` + `.github/workflows/anlagen.yml` monatlich → `data/anlagen.json`, 0,7 MB: Solar/Speicher/Wasser/Bio/Offshore mit Koordinaten, Windparks aus Einzelanlagen summiert, Kohle/Gas/Müll nur ohne Koordinaten im Register → Mitte von PLZ/Landkreis via GeoNames, Kennzeichen `g=0` „ungefähr“), Grenzfluss-Pfeile je Land (Energy-Charts cbpf, animiert, Import/Export), HGÜ (Ultranet in Betrieb – Status nur laut Auftrag, unbestätigt –, SuedLink ×2, SuedOstLink; schematisch), DWD-Warnstufe je Land als Schraffur, 8 Ebenen-Schalter, Zoom/Pinch/Ziehen/Doppelklick, Knöpfe DE/BB, Steckbrief (Auslastung nur „geschätzt aus Bundes-Auslastung des Typs“). Punkte als je ein Pfad je Typ/Größe → flüssig.
- **B2 Lage-Kopf** (`app/stromplus.js`): Stromampel, DWD-Warnzahl (in BB-Ansicht nur Brandenburg), StromGedacht (TransnetBW, API `now` + 24-h-Vorschau), günstigstes 3-h-Fenster (aus strom.json).
- **B3 Strom-Reiter**: „Heute seit 00:00“ (Verbrauch GWh, Anteil erneuerbar, Börsenwert, Ø ct/kWh lastgewichtet, CO₂ aus groben direkten Faktoren), Mix gruppiert (Erneuerbar/Speicher/Fossil, Balken), Erneuerbaren-Prognose (ren_share_forecast, derzeit ~24 h verfügbar, Titel dynamisch), Stundenwechsel-Tracker in `netz.js` (Sprung ±3 min um volle Stunde, ≈15 MW/mHz).
- **B4**: Pumpspeicher-Schätzung (SMARD 4070/4387, relativ zur 10-Wochen-Spanne, als Schätzung gekennzeichnet), Regelzonen-Last (4 ÜNB), Netzbelastungs-Index (30/30/20/20, eigene Näherung) auch im Risikomodell als Faktor „Netzbelastung“ (gelb ab 80, rot ab 92, Deckel gelb). **Nicht gebaut: Frequenzklang** (Frequenz ist nur stündlich/Minutenwert, kein Live-Strom → wenig Sinn; nur mit HA-Live-Wert sinnvoll).
- Daten: neuer Job `strom_plus.json` in `fetch_data.py` (stündlich, `scripts/lage_plus.py`; jeder Teil fällt einzeln aus, `fehler_teile`; `quellen` mit Lizenzen im JSON). Quellen im Mehr-Reiter, Changelog 1.5.0, README ergänzt. Version 1.5.0 in index.html/app.js/sw.js/manifest; SW-Hülle um karte.js/stromplus.js erweitert.
- Getestet lokal (Mac-Browser-Pane): iPhone 375×812 und Desktop 1280×800, Konsole ohne App-Fehler (nur „unknown error fetching the script“ = Service-Worker-Registrierung im Test-Pane, nicht App-Code), Tippen auf Anlage/Zoom/BB ok. Screenshots `_analyse/screens-1.5.0/`. **Offen:** echter iPhone-Test (Pinch, Flüssigkeit), Probe der Workflows auf GitHub, Auslastungsschätzung für PV nachts = 0 % (korrekt).
- Bekannte Grenzen: DWD nur 1–3 Abfragepunkte je Land (höchste Stufe, nicht flächengenau); Karte zeigt keine Gasspeicher/Rechenzentren/H2 des Vorbilds (nicht gefordert).

## 13.12.2026 (abends) Vorbild StromLive DE untersucht
- Nutzer will Karte + ganze Seite von stromnetz-live.de in die App. Analyse + Quellen + Bauplan: `_analyse/VORBILD-STROMLIVE.md`. Quellen live getestet: Energy-Charts cbpf/signal/ren_share_forecast, Bright Sky /alerts, StromGedacht /v1/now, MaStR-JSON (≥10 MW, mit Koordinaten). Eigenes Maggie-Design, kein Nachbau ihres Aussehens/Namens.

## 13.12.2026 (mittags) v1.4.0: Fable-Gesamtprüfung umgesetzt
- Bericht `_analyse/FABLE-PRUEFUNG-GESAMT.md`, alle 10 Punkte: BNetzA-Randtag-Prüfung (09.12. verworfen, Historie korrigiert), Strompreis laufende Stunde + 2 SMARD-Wochendateien, `meta.quellen` je Datei, einheitliche Schwellen `app/schwellen.js` (100/200 mHz, 15 min Alter, Lagebild 40 min), Gas-Dauerregeln getrennt, Gas-Einordnung „X von 17 Wintern“ + Kälte-Wahrscheinlichkeit (Open-Meteo Ensemble), Kraftstoff Tagesmedian, neue Quellen strom_prognose/strom_50hertz/weltraumwetter/frankreich, Risiko-Kachel mit Ausfällen/NOAA/FR-Atom, iPhone: Minutenabruf nur meta+stromausfall, Schrift ≥ 11 px, 5 Reiter (Preise unter Mehr).
- HA: `energie_abruf.yaml` stößt `ausfall.yml` alle 15 min an (GitHub-Cron nur noch :41 Reserve), Lagebild-veraltet-Push ab 40 min. Bahn eigene concurrency-Gruppe, daten.yml Push-Wiederholung.
- Gegenprobe Verbrauch vs. Erzeugung+Import live (bd73677): IT jetzt „unsicher“, kein Land ≥ Stufe 2.
- Fable prüft ganze App + neue Datenquellen → `_analyse/FABLE-PRUEFUNG-GESAMT.md`.
- Geklärt: Maggie hängt direkt am Netz (ist selbst der Notstrom) → EASun 1 sieht Netzausfall direkt, „Netz vor Ort weg“ greift.

## 13.12.2026 (morgens) v1.2.2–1.3.0 + HA-Blackout-Alarme
- Neue Quellen live: DB OpenBoards (20 Bahnhöfe), Cloudflare Radar (Ausfälle + Internetverkehr), Kraftwerke/Import (Energy-Charts). ENTSO-E A80 vorbereitet (wartet auf Token).
- Fable-Prüfung: `_analyse/FABLE-PRUEFUNG-AUSFALL.md`, alle 10 Punkte umgesetzt (v1.3.0): Einbruch-Filter umgedreht, Ampel „Messung + Bestätigung“ mit `gruende`, eigener Workflow `ausfall.yml` alle 15 min (Zeitbudget 420 s, stromausfall aus fetch_data entfernt), Nachrichten-Filter Ausland/Rückblick, REE-Zeitzone, PT bei Cloudflare, `veraltet` (>6 h), `quellen_alarm`.
- HA-Paket `/config/packages/stromausfall_live.yaml` v2 (Kopie `_analyse/ha-stromausfall_live.yaml`): Frequenz doppelt (netzfrequenz.info + EASun 1 lokal, `sensor.netzfrequenz_abweichung_bestatigt`), Vorwarnung 150 / Alarm 200 mHz critical / Sprung, Netz Haus (an `input_boolean.landstrom_ueberwachen`), Unterspannung <195 V, Quelle-weg-Wächter, NINA Oberhavel+Berlin, Lagebild-REST (raw GitHub) mit Push bei Stufe 3 / Quellen weg / veraltet.
- Starlink-Recherche: `_analyse/starlink-blackout-recherche.md`.

## 10.12.2026 Stündlicher Abruf über Home Assistant
- GitHub-Zeitplan fiel oft aus (3–4 statt 24 Läufe/Tag). Jetzt: HA-Paket packages/energie_abruf.yaml startet jede Stunde um :05 den Workflow daten.yml (rest_command, Schlüssel im Feld input_text.energie_github_schluessel, nur Actions-Schreibrecht). Probeaufruf 204 ok.
- **Schlüssel läuft am 09.01.2027 ab** (30 Tage, Vorgabe 1 Jahr griff nicht) → vorher neuen anlegen und ins Feld einfügen.

## Verlauf (neueste oben)

### 13.12.2026 (früh) – v1.2.0 live, v1.2.1 lokal
- v1.2.0 gepusht (Commit 0b27a19), erster GitHub-Lauf: alle 15 Quellen ok (IODA klappt auf GitHub).
- Cloudflare-Token „energie-app-radar“ (nur Radar lesen) angelegt, als GitHub-Secret CLOUDFLARE_RADAR_TOKEN hinterlegt; daten.yml reicht es durch. q_cloudflare in stromausfall.py: laufender Stromausfall → Stufe 2, landesweit → 3; Meldung oben in der Länderliste. Nur mit Testdaten geprüft.
- ENTSO-E: Konto angelegt, Mail „Restful API access“ gesendet, Ticket #9483840.
- Meine Messpunkte: Mac-Chrome per HA-OAuth verbunden (Funnel-Adresse), iPhone braucht Token. Sensoren: PV HohenN., PVSonnenb., Maggie1 (Maggie2 0 Hz, EASun 1 unavailable).

### 13.12.2026 – v1.2.0 lokal fertig (nicht gepusht): Reiter „Ausfälle“
- Ausbau „beste Quellen“: Messwerte statt nur Meldungen – Stromverbrauch je Land (Energy-Charts/ENTSO-E 29 Länder, alle 2 h; Elexon GB; Red Eléctrica ES gegen Vorhersage; Statnett Nordeuropa/Baltikum live) und Netzfrequenz je Synchrongebiet (Kontinent, GB/Elexon, Nord/Statnett). Ausfall = plötzlicher Einbruch ggü. eigenem Tagestrend (Vergleich Vorwoche, Rauschen je Land, unsichere Daten mit ?). Dazu Krisinformation.se, Mastodon-Hashtags. Übersicht: _analyse/stromausfall-quellen.md (Nachtrag).
- Live-Bereich (Browser, alle 15 s, ohne Server): GB-Frequenz Elexon (15-s-Werte), Spanien-Verbrauch REE, UKPN-Störungen live, DE-Frequenz aus HA (Referenz-/WR-Sensoren) sonst Datenabruf; Alarm-Banner bei Großstörung. Satellit: NASA GIBS VIIRS NOAA-20 Nachtlicht letzte Nacht + Black Marble 2016 zum Vergleich.
- HA-Paket /config/packages/stromausfall_live.yaml (Kopie _analyse/ha-stromausfall_live.yaml), 13.12. 04:16 aktiv: sensor.netzfrequenz_referenz_live (netzfrequenz.info alle 10 s), sensor.netzfrequenz_nordeuropa (Statnett 1 min), sensor.nina_stromwarnungen(+_titel) (5 min), sensor.netzfrequenz_abweichung; Automationen Push iPhone bei ≥200 mHz 20 s (max. alle 30 min) und neuer NINA-Stromwarnung. App liest _live und nordeuropa über HA-Verbindung (ha.js REF_MUSTER erweitert). Push noch nicht real getestet.
- Nutzer will Schlüssel für DB (Timetables), Cloudflare Radar, ENTSO-E → legt Konten selbst an, Eintrag per HA-Eingabefeld.
- Offen: DE sekundengenau braucht HA (REST-Sensor netzfrequenz.info + Push-Alarm) oder Cloudflare Worker (Energy-Charts/netzfrequenz/Statnett/NINA ohne CORS). DE-Netzbetreiber: keine offenen Schnittstellen. Bahn: DB-API nur mit Schlüssel. Straßenbeleuchtung: keine offenen Daten → Satellit.
- Optional mit kostenlosem Schlüssel (Nutzer müsste anlegen): Cloudflare Radar (Internetausfälle mit Ursache Strom), ENTSO-E (Kraftwerks-/Leitungsausfälle).
- Neuer 6. Reiter mit Leaflet-Karte (app/vendor/leaflet, OSM-Kacheln je Kachel per CSS-Filter dunkel; CARTO braucht inzwischen Schlüssel), app/ausfall.js.
- Daten: scripts/stromausfall.py → data/stromausfall.json (Job „stromausfall“ in fetch_data.py, stündlich). Quellen: UKPN, Northern Powergrid, National Grid ED (Live-Störungen mit Ort, postcodes.io), NINA (Stichwort Strom), Google News RSS 39 Länder (nur Landes-Domain + Suchwort im Titel, Spam-Filter), GDACS, Copernicus EMS, IODA, Netzfrequenz.
- Länder-Ampel: Nachrichten relativ zum Median der letzten 7 Tage (news_verlauf); „großflächig“ aus Nachrichten erst, wenn Basis da (≥6 Läufe).
- Recherche: _analyse/stromausfall-quellen.md – offene Live-Ausfalldaten mit Ort gibt es nur in UK; Festland (E.DIS, Enedis, Liander, Vattenfall …) ohne offene Schnittstelle. SPEN/ENWL Portale 403, ESB/ENTSO-E nur mit Schlüssel.
- Lokal geprüft (Desktop + Handy, keine Konsolenfehler). Am Mac: GDACS gerade nicht erreichbar, IODA SSL-Fehler (lokales Python) – im GitHub-Job prüfen.

### 10.12.2026 – v1.1.2 mit OK hochgeladen
- Fernbedienung: Runter sprang an den Reitern vorbei am Inhalt, Hoch sprang in die Reiter; tv-nav.js v1.1.0 (links/rechts in Reitern + Reiterwechsel am Rand), inset in app.css ersetzt (Chrome 84). Lokal geprüft (alle 5 Seiten runter/hoch), am TV ungetestet.

### 09.12.2026 – v1.1.1
- Neues App-Icon (Vorschlag 6 „Prognose“, Quellen in _analyse/icons/), hochgeladen.

### 09.12.2026 – v1.1.0 hochgeladen und live geprüft
- Netzfrequenz-Seite, Meine Messpunkte, Blackout-Risiko, Prüfschleife/Treffsicherheit; Action grün, Vorausschau neu gerechnet (Sigma 0,10), manueller Start rechnet immer neu.
- Offen: Messpunkte nur mit Testdaten geprüft; Ereignisliste erst 8 von 30 Tagen; Karte aus Blackout-Kieker nicht übernommen; CSP connect-src offen (HA-Adresse frei).

### 09.12.2026 – v1.1.0 lokal fertig (nicht committet, nicht gepusht)
- Neu: Seiten Netzfrequenz, Meine Messpunkte (HA, nur im Browser), Blackout-Risiko, Vorsorge, Region, Treffsicherheit; Prüfschleife scripts/pruefschleife.py (data/pruefschleife.json, data/kalibrierung.json).
- Achtung Modellprüfung: Sigma gilt jetzt aus data/kalibrierung.json (Konstanten in modell.py sind nur Rückfall).
- Getestet mit Playwright (HA nachgebildet), Screenshots _analyse/v110-*.png. Offen: echter HA-Test, Karte aus Blackout-Kieker, iPhone/Fire TV.

### 09.12.2026 – v1.0.0 live
- Neue Oberfläche app/ (Maggie-Design, 5 Reiter, PWA, Logbuch, Icon) + Modell v11 gepusht (85cbbad), Nutzer-OK zum Push. Root index.html leitet auf app/ um, alte Seite = klassisch.html (Knopf unter Mehr → Optionen).
- Action lief, agsi_historie.json (2018–2026) + nettoimport_historie.json da; Ampel live rot (kalt leer 27.2., normal 1.2.: 21,6 %).
- Modellprüfungs-Aufgabe angepasst (rueckrechnung_lowo, Band-Trefferquote).
- Offen: Detail-Diagramme nur umgefärbt; Mini-Kacheln auf iPhone unter dem ersten Bildschirm; Nachprüfung mit echter AGSI-Historie (Fable).
- Nachprüfung fertig (34 Fälle, 9 Winter): netto besser auf allen Horizonten (1.4. 10,1 → 7,1 pp). Band zu schmal (67 % statt 80 %): Patch _analyse/umsetzung/nachpruefung.patch (Sigma 0,08→0,10 / 0,11→0,13) eingespielt, hochgeladen und live (09.12.).

### 09.12.2026 – Überarbeitung gestartet
- Wunsch: übersichtlicher, Maggie-Design, Vorhersagemodell prüfen/vergleichen/verbessern.
- Fable analysiert Modell + Backtest (_analyse/MODELL-ANALYSE.md), Sonnet macht Design-Konzept (_analyse/DESIGN-KONZEPT.md).
- Plan _analyse/PLAN.md am 09.12. komplett freigegeben. Ampel: Prognose 1.2. >30 % grün, 15–30 % gelb, <15 % oder „kalt“ erreicht 0 % vor 1.4. rot.
- Umsetzung gestartet; Push erst nach lokaler Testversion + OK.
- Modell-Patch (Fable) lokal eingespielt (scripts/modell.py, fetch_data.py; Modellversion 11, Umschaltung 1.12.–31.3.). Backtest 1.4.: 8,7 → 6,1 pp (echtes Wetter). Ampel-Regel inkl. „kalt“ vom Nutzer bestätigt (heute rot).
- Offen: nach Push Action laufen lassen → agsi_historie.json, dann Backtest mit echter AGSI-Historie; Modellprüfungs-Aufgabe soll rueckrechnung_lowo lesen.

### 07.12.2026 – Prüfung
- Letzte Modellprüfung 01.12.: MAE 0,11/0,19 pp (3/7 T), keine Änderung (PR 32).
- Nächste automatische Prüfung: 15.12.2026, 08:00 (Aufgabe aktiv). Bis dahin nichts zu tun.

### 06.12.2026 – Stand übernommen

**Erledigt**
- Web-App mit Gas, Strom, Kraftstoff, Wetter
- Datenabruf per GitHub Action alle 15 Minuten

**Offen**
- Ergebnis der Modellprüfung in Memory energieversorgung-modellpruefung

**Nächster Schritt**
- Nächste automatische Modellprüfung abwarten
