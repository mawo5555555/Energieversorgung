#!/usr/bin/env python3
"""Holt Energiedaten aus offenen Quellen und schreibt sie als JSON nach data/.

Läuft im GitHub-Job (siehe .github/workflows/daten.yml). Jede Quelle ist einzeln abgesichert:
Fällt eine aus, bleibt der letzte gute Stand in data/ erhalten und die Datei bekommt ein Feld "fehler".

Schlüssel kommen aus Umgebungsvariablen (im Repository unter Settings, Secrets):
  GIE_API_KEY            Gasspeicher (AGSI+) und LNG (ALSI), kostenlos bei GIE
  TANKERKOENIG_API_KEY   Kraftstoffpreise (Tankerkönig), kostenlos
Nur Standardbibliothek, keine Abhängigkeiten.
"""
import csv
import io
import json
import os
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "data")
CFG = os.path.join(ROOT, "config")
UA = "energieversorgung-brandenburg/0.1 (+https://github.com)"
NOW = datetime.now(timezone.utc)


def http(url, headers=None, timeout=60):
    req = urllib.request.Request(url, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8")


def get_json(url, headers=None, timeout=60):
    return json.loads(http(url, headers, timeout))


def read(name, default=None):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def write(name, obj):
    os.makedirs(DATA, exist_ok=True)
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write("\n")


def stamp():
    return NOW.strftime("%Y-%m-%dT%H:%M:%SZ")


def write_tage(name, kopf, tage):
    """Schreibt eine Tagesreihe platzsparend: eine Zeile je Tag (bleibt in Git gut vergleichbar)."""
    os.makedirs(DATA, exist_ok=True)
    teile = [json.dumps(k, ensure_ascii=False) + ": " + json.dumps(v, ensure_ascii=False, separators=(",", ":")) for k, v in kopf.items()]
    zeilen = ",\n".join(f'  "{t}": ' + json.dumps(tage[t], separators=(",", ":")) for t in sorted(tage))
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        f.write("{\n " + ",\n ".join(teile) + ',\n "tage": {\n' + zeilen + "\n }\n}\n")


def merke_nettoimport(quelle, werte, beschreibung):
    """Hält Tageswerte des Nettoimports (GWh/Tag) dauerhaft fest; vorhandene Tage anderer Quellen bleiben erhalten."""
    try:
        alt = read("nettoimport_historie.json", {}) or {}
        tage = alt.get("tage", {})
        idx = {"entsog": 0, "bnetza": 1}[quelle]
        for t, v in werte.items():
            if v is None:
                continue
            z = tage.get(t) or [None, None]
            z[idx] = round(float(v), 1)
            tage[t] = z
        quellen = alt.get("quellen", {})
        quellen[quelle] = beschreibung
        write_tage("nettoimport_historie.json", {"stand": stamp(), "einheit": "GWh pro Tag", "spalten": ["entsog", "bnetza"], "quellen": quellen}, tage)
    except Exception as e:  # noqa: BLE001
        print("FEHL nettoimport_historie", e, file=sys.stderr)


QUELLEN_STATUS = {}  # Dateiname -> {ok, fehler, fach_datum}; wird am Ende des Laufs in meta.json["quellen"] geschrieben


def fach_datum(obj):
    """Fachliches Datum einer Quelle (Gastag, Kursdatum, Messzeit), soweit die Datei eines erkennen lässt."""
    if not isinstance(obj, dict):
        return None
    for k in ("daten_stand_ms",):
        if isinstance(obj.get(k), (int, float)):
            return datetime.fromtimestamp(obj[k] / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    for k in ("tag", "datum", "gastag", "zeit", "hz_zeit", "kp_aktuell_zeit", "daten_stand", "stand_daten"):
        if isinstance(obj.get(k), str) and obj[k]:
            return obj[k]
    ts = obj.get("tage")
    if isinstance(ts, dict) and ts:
        return max(ts)
    if isinstance(ts, list) and ts and isinstance(ts[-1], str):
        return ts[-1]
    return None


def keep_on_error(name, fn):
    """Führt eine Quelle aus; bei Fehler bleibt der alte Stand, nur "fehler" wird gesetzt."""
    try:
        out = fn()
        if out is not None:
            write(name, out)
        print("ok  ", name)
        cur = out if out is not None else read(name, {})
        QUELLEN_STATUS[name] = {"ok": not (isinstance(cur, dict) and cur.get("fehler")), "fehler": (cur.get("fehler") if isinstance(cur, dict) else None), "fach_datum": fach_datum(cur)}
    except Exception as e:  # noqa: BLE001
        old = read(name, {})
        old["fehler"] = f"{type(e).__name__}: {e}"[:700]
        old["fehler_stand"] = stamp()
        write(name, old)
        print("FEHL", name, old["fehler"], file=sys.stderr)
        QUELLEN_STATUS[name] = {"ok": False, "fehler": old["fehler"][:200], "fach_datum": fach_datum(old)}


# ---------- Netzfrequenz ----------
def frequenz():
    # Inoffizielle Quelle (netzfrequenz.info), liefert nur die Zahl, z. B. 50.002
    hz = float(http("https://www.netzfrequenz.info/json/act.json", timeout=20).strip())
    if not 45 <= hz <= 55:
        raise ValueError(f"unplausibler Wert {hz}")
    old = read("frequenz.json", {})
    verlauf = [p for p in old.get("verlauf", []) if p[0] > (NOW - timedelta(hours=24)).timestamp()]
    verlauf.append([int(NOW.timestamp()), hz])
    return {"stand": stamp(), "hz": hz, "hz_zeit": stamp(), "hz_zeit_ts": int(NOW.timestamp()), "hinweis_alter": "Einzelwert zum Abrufzeitpunkt (hz_zeit); nach 15 min nicht mehr als aktuell bewerten.",
            "quelle": "netzfrequenz.info (inoffiziell)", "verlauf": verlauf[-300:]}


# ---------- Netzfrequenz-Historie (Energy-Charts, Fraunhofer ISE, CC BY 4.0) ----------
# 1-s-Werte werden zu Minutenwerten verdichtet: eine Datei je UTC-Tag in data/netzfrequenz/ (abgeschlossene Tage
# ändern sich nicht mehr, das hält das Repository klein). Werte als Abweichung von 50 Hz in mHz.
EC_FREQ = "https://api.energy-charts.info/frequency?region=DE-Freiburg"
EC_QUELLE = "Energy-Charts (Fraunhofer ISE), CC BY 4.0, Messpunkt Freiburg"
FREQ_TAGE = 7            # abgeschlossene Tage zusätzlich zum laufenden
EREIGNIS_TAGE = 30


def ec_hole(url, versuche=3):
    for i in range(versuche):
        try:
            d = get_json(url, timeout=90)
            time.sleep(3)  # Energy-Charts antwortet bei schneller Folge mit 429
            return d
        except Exception:  # noqa: BLE001
            if i + 1 >= versuche:
                raise
            time.sleep(15 * (i + 1))


def kompakt_schreiben(name, obj):
    pfad = os.path.join(DATA, name)
    os.makedirs(os.path.dirname(pfad), exist_ok=True)
    zeilen = ",\n".join(json.dumps(k) + ":" + json.dumps(v, ensure_ascii=False, separators=(",", ":")) for k, v in obj.items())
    with open(pfad + ".tmp", "w", encoding="utf-8") as f:
        f.write("{\n" + zeilen + "\n}\n")
    os.replace(pfad + ".tmp", pfad)


def freq_ereignisse(sek):
    """sek: {unix: Abweichung in mHz}. Liefert (Ausschläge über ±100 mHz, größte Änderungen innerhalb von 5 s)."""
    aus, lauf = [], None
    for t in sorted(sek):
        d = sek[t]
        if abs(d) <= 100:
            continue
        if lauf and t - lauf["ende"] <= 60:
            lauf["ende"], lauf["dauer"] = t, lauf["dauer"] + 1
            if abs(d) > abs(lauf["extrem"]):
                lauf["extrem"], lauf["t_extrem"] = d, t
        else:
            lauf = {"t": t, "ende": t, "dauer": 1, "extrem": d, "t_extrem": t}
            aus.append(lauf)
    aus = sorted(aus, key=lambda a: -abs(a["extrem"]))[:40]
    for a in aus:
        a["grenze"] = 150 if abs(a["extrem"]) > 150 else 100
        a["extrem"] = round(a["extrem"], 1)
        a.pop("ende")
    kand = sorted(((abs(sek[t] - sek[t - 5]), t - 5) for t in sek if t - 5 in sek), reverse=True)
    spr = []
    for _, t in kand:
        if len(spr) >= 5:
            break
        if all(abs(t - s["t"]) >= 600 for s in spr):
            spr.append({"t": t, "sek": 5, "delta": round(sek[t + 5] - sek[t], 1), "von": round(sek[t], 1), "nach": round(sek[t + 5], 1)})
    return sorted(aus, key=lambda a: a["t"]), sorted(spr, key=lambda a: a["t"])


def freq_tag(tag, roh):
    """Verdichtet die 1-s-Werte eines UTC-Tages. Liefert (Tagesobjekt, Ausschläge, Sprünge) oder None."""
    t0 = int(datetime(tag.year, tag.month, tag.day, tzinfo=timezone.utc).timestamp())
    sek = {}
    for t, v in zip(roh.get("unix_seconds") or [], roh.get("data") or []):
        if v is not None and 45 < v < 55 and t0 <= t < t0 + 86400:
            sek[int(t)] = (v - 50) * 1000
    if not sek:
        return None
    minuten = {}
    for t, d in sek.items():
        minuten.setdefault((t - t0) // 60, []).append(d)
    laenge = max(minuten) + 1
    reihen = {k: [None] * laenge for k in ("m", "lo", "hi", "sd", "n", "a05", "a10", "a15")}
    for i, w in minuten.items():
        mittel = sum(w) / len(w)
        reihen["m"][i] = round(mittel, 1)
        reihen["lo"][i] = round(min(w), 1)
        reihen["hi"][i] = round(max(w), 1)
        reihen["sd"][i] = round((sum((x - mittel) ** 2 for x in w) / len(w)) ** 0.5, 1)
        reihen["n"][i] = len(w)
        for k, grenze in (("a05", 50), ("a10", 100), ("a15", 150)):
            reihen[k][i] = sum(1 for x in w if abs(x) > grenze)
    aus, spr = freq_ereignisse(sek)
    schnipsel = {}  # 1-s-Ausschnitte (±45 s) zu den Ereignissen, für die Lupe in der App
    for mitte in [a["t_extrem"] for a in sorted(aus, key=lambda a: -abs(a["extrem"]))[:12]] + [s["t"] + 2 for s in spr]:
        schnipsel[str(mitte)] = [round(sek[t]) if t in sek else None for t in range(mitte - 45, mitte + 46)]
    letzte = max(sek)
    obj = {"tag": tag.isoformat(), "t0": t0, "werte": len(sek), "letzter": [letzte, round(50 + sek[letzte] / 1000, 4)], "quelle": EC_QUELLE,
           "einheit": "Abweichung von 50 Hz in mHz je Minute (m Mittel, lo/hi 1-s-Extreme, sd Streuung, a05/a10/a15 Sekunden außerhalb)",
           **reihen, "schnipsel": schnipsel}
    return obj, aus, spr


def netzfrequenz():
    heute = NOW.date()
    tage = [heute - timedelta(days=i) for i in range(FREQ_TAGE, -1, -1)]
    ereig = read("frequenz_ereignisse.json", {}) or {}
    aus, spr, abgedeckt = ereig.get("ausschlaege", []), ereig.get("spruenge", []), set(ereig.get("tage", []))
    fehl, geholt = [], 0
    for tag in tage:
        iso = tag.isoformat()
        alt = read(f"netzfrequenz/{iso}.json")
        if alt and alt.get("fertig") and iso in abgedeckt:
            continue
        try:
            url = EC_FREQ if tag == heute else f"{EC_FREQ}&start={iso}&end={iso}"
            erg = freq_tag(tag, ec_hole(url))
        except Exception as e:  # noqa: BLE001  ein Tag darf die anderen nicht aufhalten
            fehl.append(f"{iso}: {type(e).__name__}: {e}")
            continue
        if not erg:
            continue
        obj, a, s = erg
        if alt and alt.get("werte", 0) > obj["werte"]:
            continue  # nie einen vollständigeren Stand überschreiben
        # abgeschlossen, wenn der Tag vorbei und praktisch vollständig ist (oder zwei Tage alt)
        obj["fertig"] = tag < heute and (obj["werte"] >= 86000 or (heute - tag).days >= 2)
        kompakt_schreiben(f"netzfrequenz/{iso}.json", obj)
        t0, t1 = obj["t0"], obj["t0"] + 86400
        aus = [x for x in aus if not t0 <= x["t"] < t1] + a
        spr = [x for x in spr if not t0 <= x["t"] < t1] + s
        abgedeckt.add(iso)
        geholt += 1

    ordner = os.path.join(DATA, "netzfrequenz")
    vorhanden = []
    for datei in sorted(os.listdir(ordner)) if os.path.isdir(ordner) else []:
        if not datei.endswith(".json"):
            continue
        if datei[:-5] < tage[0].isoformat():
            os.remove(os.path.join(ordner, datei))
        else:
            vorhanden.append(datei[:-5])
    grenze = NOW.timestamp() - EREIGNIS_TAGE * 86400
    ab = (heute - timedelta(days=EREIGNIS_TAGE)).isoformat()
    kompakt_schreiben("frequenz_ereignisse.json", {
        "stand": stamp(), "quelle": EC_QUELLE, "einheit": "mHz Abweichung von 50 Hz",
        "tage": sorted(t for t in abgedeckt if t >= ab),
        "ausschlaege": sorted((x for x in aus if x["t"] >= grenze), key=lambda x: x["t"]),
        "spruenge": sorted((x for x in spr if x["t"] >= grenze), key=lambda x: x["t"]),
    })
    if not geholt and fehl:
        raise RuntimeError("; ".join(fehl))
    letzter = None
    for iso in reversed(vorhanden):
        d = read(f"netzfrequenz/{iso}.json")
        if d:
            letzter = {"t": d["letzter"][0], "hz": d["letzter"][1]}
            break
    out = {"stand": stamp(), "quelle": EC_QUELLE, "tage": vorhanden, "letzter": letzter}
    if fehl:
        out["hinweis"] = "; ".join(fehl)[:500]
    return out


# ---------- Stromflüsse zu den Nachbarn und installierte Leistung (Energy-Charts, CC BY 4.0) ----------
def netz_umfeld():
    old = read("netz_umfeld.json", {}) or {}
    out = {"stand": stamp(), "quelle": "Energy-Charts (Fraunhofer ISE), CC BY 4.0", "fluesse": old.get("fluesse"), "installiert": old.get("installiert")}
    fehl = []
    try:
        heute = NOW.date()
        d = ec_hole("https://api.energy-charts.info/cbpf?country=de&start=%s&end=%s" % (heute - timedelta(days=2), heute + timedelta(days=1)), versuche=2)
        ts, cs = d["unix_seconds"], d["countries"]
        # letzter Zeitpunkt mit mindestens 3 Grenzen ungleich 0 (die jüngsten Viertelstunden sind oft unvollständig)
        idx = max(i for i in range(len(ts)) if sum(1 for c in cs if c["name"] != "sum" and c["data"][i] not in (None, 0)) >= 3)
        out["fluesse"] = {"zeit": ts[idx], "laender": [{"name": c["name"], "gw": c["data"][idx]} for c in cs]}
    except Exception as e:  # noqa: BLE001
        fehl.append(f"Flüsse: {type(e).__name__}: {e}")
    try:
        d = ec_hole("https://api.energy-charts.info/installed_power?country=de&time_step=monthly&installation_decommission=false", versuche=2)
        werte = {}
        for p in d["production_types"]:
            w = [v for v in p["data"] if v is not None]
            if w:
                werte[p["name"]] = w[-1]
        out["installiert"] = {"monat": d["time"][-1], "gw": werte}
    except Exception as e:  # noqa: BLE001
        fehl.append(f"Installierte Leistung: {type(e).__name__}: {e}")
    if len(fehl) == 2:
        raise RuntimeError("; ".join(fehl))
    if fehl:
        out["hinweis"] = fehl[0][:500]
    return out


# ---------- Strom (SMARD, Bundesnetzagentur) ----------
SMARD = "https://www.smard.de/app/chart_data"
ERZEUGUNG = {
    1223: "Braunkohle", 4069: "Steinkohle", 4071: "Erdgas", 1224: "Kernenergie",
    1225: "Wind offshore", 4067: "Wind onshore", 4068: "Photovoltaik", 1226: "Wasserkraft",
    1227: "Sonstige Konventionelle", 1228: "Sonstige Erneuerbare", 4070: "Pumpspeicher",
}


def smard_series(filter_id, region, res, wochen=2):
    """Fügt die letzten `wochen` Wochendateien zusammen (am Wochenwechsel ist die neueste Datei kurz leer oder halb)."""
    idx = get_json(f"{SMARD}/{filter_id}/{region}/index_{res}.json")["timestamps"]
    rows = {}
    for ts in idx[-wochen:]:
        try:
            for t, v in get_json(f"{SMARD}/{filter_id}/{region}/{filter_id}_{region}_{res}_{ts}.json")["series"]:
                rows[t] = v
        except Exception:  # noqa: BLE001
            if ts == idx[-1] and wochen == 1:
                raise
    return [(t, rows[t]) for t in sorted(rows) if rows[t] is not None]


def berlin_mitternacht(tage_versatz=0):
    """Beginn des Berliner Kalendertags (heute + Versatz) als UTC-Epochensekunden."""
    from zoneinfo import ZoneInfo
    z = ZoneInfo("Europe/Berlin")
    d = datetime.now(z).replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=tage_versatz)
    return int(d.astimezone(timezone.utc).timestamp())


def strom():
    reihen = {}
    for fid, name in ERZEUGUNG.items():
        s = smard_series(fid, "DE", "quarterhour")
        if s:
            reihen[name] = dict(s)
    lastreihe = dict(smard_series(410, "DE", "quarterhour"))
    # Letzter Zeitpunkt, an dem alle Reihen (Erzeugungsträger mit Daten und Last) einen Wert haben
    neuester = max([max(r) for r in reihen.values()] + [max(lastreihe)])
    reihen = {n: r for n, r in reihen.items() if max(r) >= neuester - 3 * 3600 * 1000}  # eingestellte Reihen (Kernenergie seit 2024) entfallen
    gemeinsam = set(lastreihe)
    for r in reihen.values():
        gemeinsam &= set(r)
    if not gemeinsam:
        raise ValueError("kein gemeinsamer Zeitpunkt der SMARD-Reihen")
    stand = max(gemeinsam)
    mix = {}
    for name, r in reihen.items():
        w = round(r[stand] * 4)  # SMARD liefert MWh je Viertelstunde, mal 4 ergibt MW
        if name == "Kernenergie" and w == 0:
            continue
        mix[name] = w
    preis = smard_series(4169, "DE-LU", "hour")
    jetzt_ms = NOW.timestamp() * 1000
    bis_jetzt = [(t, v) for t, v in preis if t <= jetzt_ms]
    zukunft = [(t, v) for t, v in preis if t > jetzt_ms]
    aktuell = bis_jetzt[-1] if bis_jetzt else None
    morgen_von, morgen_bis = berlin_mitternacht(1) * 1000, berlin_mitternacht(2) * 1000
    morgen = [(t, v) for t, v in preis if morgen_von <= t < morgen_bis]
    out = {
        "stand": stamp(),
        "daten_stand_ms": stand,
        "erzeugung_mw": mix,
        "verbrauch_mw": round(lastreihe[stand] * 4),
        "preis_eur_mwh": aktuell[1] if aktuell else None,  # = preis_aktuell.eur_mwh (letzte Stunde bis jetzt)
        "preis_aktuell": {"eur_mwh": aktuell[1], "zeit_ms": aktuell[0], "zeit": datetime.fromtimestamp(aktuell[0] / 1000, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "aufloesung": "Stundenmittel (Day-Ahead)"} if aktuell else None,
        "preis_verlauf": [[t // 1000, v] for t, v in bis_jetzt[-48:]],
        "preis_zukunft": [[t // 1000, v] for t, v in zukunft],
        "preis_morgen": ({"mittel": round(sum(v for _, v in morgen) / len(morgen), 2), "min": min(v for _, v in morgen), "max": max(v for _, v in morgen),
                          "verlauf": [[t // 1000, v] for t, v in morgen]} if morgen else None),
        "quelle": "Bundesnetzagentur | SMARD.de",
        "lizenz": "CC BY 4.0",
    }
    return out


def smard_stunden(filter_id, region, von_s, bis_s):
    """Viertelstundenwerte (MWh je 15 min) zu Stundenmittelwerten in MW; Schlüssel = UTC-Stunde in Sekunden."""
    eimer = {}
    for t, v in smard_series(filter_id, region, "quarterhour"):
        ts = t // 1000
        if von_s <= ts < bis_s:
            eimer.setdefault(ts - ts % 3600, []).append(v * 4)
    return {h: round(sum(w) / len(w)) for h, w in eimer.items() if w}


# ---------- Strom-Prognosen Deutschland (SMARD: 411 Verbrauch, 122 Erzeugung, 5097 Wind+PV, 4359 Residuallast) ----------
def strom_prognose():
    von, bis = berlin_mitternacht(0), berlin_mitternacht(2)
    ids = {"verbrauch": 411, "erzeugung": 122, "wind_pv": 5097, "residual": 4359}
    reihen = {k: smard_stunden(i, "DE", von, bis) for k, i in ids.items()}
    if not reihen["verbrauch"] or not reihen["wind_pv"]:
        raise ValueError("SMARD-Prognosen leer")
    stunden = sorted(set().union(*[set(r) for r in reihen.values()]))
    verlauf = []
    for h in stunden:
        z = {"ts": h}
        for k, r in reihen.items():
            z[("residual_ist" if k == "residual" else k) + "_mw"] = r.get(h)  # 4359 ist die gemessene (nachlaufende) Residuallast
        z["residual_prognose_mw"] = (z["verbrauch_mw"] - z["wind_pv_mw"]) if z.get("verbrauch_mw") is not None and z.get("wind_pv_mw") is not None else None
        verlauf.append(z)
    jetzt = int(NOW.timestamp()) - 3600  # laufende Stunde mitnehmen
    zukunft = [z for z in verlauf if z["ts"] >= jetzt]
    anteile = [(round(z["wind_pv_mw"] / z["verbrauch_mw"] * 100, 1), z["ts"]) for z in zukunft if z.get("wind_pv_mw") is not None and z.get("verbrauch_mw")]
    res = [(z["residual_prognose_mw"], z["ts"]) for z in zukunft if z.get("residual_prognose_mw") is not None]
    out = {"stand": stamp(), "einheit": "MW (Stundenmittel)", "von": von, "bis": bis, "verlauf": verlauf,
           "kennzahlen": {
               "min_anteil_wind_pv_prozent": min(anteile)[0] if anteile else None, "min_anteil_wind_pv_zeit": min(anteile)[1] if anteile else None,
               "max_residuallast_mw": max(res)[0] if res else None, "max_residuallast_zeit": max(res)[1] if res else None,
               "min_wind_pv_mw": min((z["wind_pv_mw"], z["ts"]) for z in zukunft if z.get("wind_pv_mw") is not None)[0] if anteile else None},
           "hinweis": "Prognose ab jetzt (laufende Stunde) bis Ende des letzten veröffentlichten Tags (morgen erst nach der Day-Ahead-Meldung, meist ab Mittag). Anteil = Wind+PV-Prognose / Verbrauchsprognose; residual_prognose_mw = Verbrauchsprognose minus Wind+PV-Prognose; residual_ist_mw = gemessene Residuallast (SMARD 4359, nachlaufend).",
           "quelle": "Bundesnetzagentur | SMARD.de", "lizenz": "CC BY 4.0"}
    return out


# ---------- Strom Regelzone 50Hertz (enthält Brandenburg): Last, Wind, PV, Braunkohle, Erdgas ----------
def strom_50hertz():
    ids = {"last": 410, "wind_onshore": 4067, "pv": 4068, "braunkohle": 1223, "erdgas": 4071}
    reihen = {k: dict(smard_series(i, "50Hertz", "quarterhour")) for k, i in ids.items()}
    reihen = {k: r for k, r in reihen.items() if r}
    if "last" not in reihen:
        raise ValueError("50Hertz-Last fehlt")
    stand = max(set.intersection(*[set(r) for r in reihen.values()]))
    werte = {k: round(r[stand] * 4) for k, r in reihen.items()}
    erz = sum(werte.get(k, 0) for k in ("wind_onshore", "pv", "braunkohle", "erdgas"))
    ab = stand - 24 * 3600 * 1000
    verlauf = [[t // 1000] + [round(reihen[k][t] * 4) if t in reihen[k] else None for k in reihen] for t in sorted(reihen["last"]) if t >= ab and t % 3600000 == 0]
    return {"stand": stamp(), "daten_stand_ms": stand, "einheit": "MW", "aktuell_mw": werte,
            "anteil_wind_pv_an_last_prozent": round((werte.get("wind_onshore", 0) + werte.get("pv", 0)) / werte["last"] * 100, 1) if werte.get("last") else None,
            "verlauf_spalten": ["ts"] + list(reihen), "verlauf_24h": verlauf,
            "hinweis": "Regelzone 50Hertz (Berlin, Brandenburg, Mecklenburg-Vorpommern, Sachsen-Anhalt, Thüringen, Sachsen, Hamburg); Viertelstundenwerte, rund 45 min Verzug.",
            "quelle": "Bundesnetzagentur | SMARD.de", "lizenz": "CC BY 4.0"}


# ---------- Weltraumwetter (NOAA SWPC) ----------
def weltraumwetter():
    sk = get_json("https://services.swpc.noaa.gov/products/noaa-scales.json", timeout=30)
    kp = get_json("https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json", timeout=30)
    tage = []
    for k in ("1", "2", "3"):
        z = sk.get(k) or {}
        g = (z.get("G") or {}).get("Scale")
        tage.append({"datum": z.get("DateStamp"), "g_stufe": int(g) if g not in (None, "") else None,
                     "r_minor_prozent": zahl((z.get("R") or {}).get("MinorProb")), "s_prozent": zahl((z.get("S") or {}).get("Prob"))})
    heute = (sk.get("0") or {}).get("G", {}).get("Scale")
    stufen = [t["g_stufe"] for t in tage if t["g_stufe"] is not None]
    prog = [[r["time_tag"], r["kp"]] for r in kp if r.get("observed") == "predicted" and r.get("kp") is not None]
    beob = [[r["time_tag"], r["kp"]] for r in kp if r.get("observed") == "observed" and r.get("kp") is not None]
    if not prog and not stufen:
        raise ValueError("NOAA-Daten leer")
    grenze = (NOW + timedelta(days=3)).strftime("%Y-%m-%dT%H:%M:%S")
    p3 = [x for x in prog if x[0] <= grenze]
    return {"stand": stamp(), "g_stufe_heute": int(heute) if heute not in (None, "") else None, "g_vorhersage_3_tage": tage,
            "g_max_3_tage": max(stufen) if stufen else None,
            "kp_aktuell": beob[-1][1] if beob else None, "kp_aktuell_zeit": beob[-1][0] if beob else None,
            "kp_prognose": prog, "kp_max_3_tage": max(x[1] for x in p3) if p3 else None,
            "hinweis": "G-Stufe 0 bis 5 (NOAA-Skala geomagnetischer Stürme); Kp 5 entspricht G1. Zeiten UTC.",
            "quelle": "NOAA Space Weather Prediction Center (US-Behörde, gemeinfrei)"}


# ---------- Frankreich (RTE éCO2mix über ODRE) ----------
def frankreich():
    q = urllib.parse.urlencode({"where": "consommation is not null and nucleaire is not null", "order_by": "date_heure desc", "limit": 1,
                                "select": "date_heure,consommation,nucleaire,ech_physiques,eolien,solaire,taux_co2"})
    d = get_json("https://odre.opendatasoft.com/api/explore/v2.1/catalog/datasets/eco2mix-national-tr/records?" + q, timeout=40)
    r = (d.get("results") or [None])[0]
    if not r:
        raise ValueError("keine ODRE-Daten")
    if not 20000 < r["consommation"] < 120000:
        raise ValueError(f"unplausibler Verbrauch {r['consommation']}")
    ech = r.get("ech_physiques")
    return {"stand": stamp(), "zeit": r["date_heure"], "verbrauch_mw": r["consommation"], "kernkraft_mw": r["nucleaire"],
            "wind_mw": r.get("eolien"), "solar_mw": r.get("solaire"), "co2_g_kwh": r.get("taux_co2"),
            "austausch_mw": ech, "export_mw": (-ech if ech is not None and ech < 0 else 0) if ech is not None else None,
            "hinweis": "austausch_mw: physikalischer Saldo wie von RTE gemeldet, negativ = Frankreich exportiert, positiv = importiert. Kernkraft rund 61 GW installiert (Auslastung hier nur grob).",
            "quelle": "RTE éCO2mix über ODRE (opendata.reseaux-energies.fr), Licence Ouverte 2.0 (unbestätigt)"}


# ---------- Gas: Pipelines und LNG (ENTSOG Transparency Platform) ----------
def entsog_tage(punkte, tage=14):
    von = (NOW - timedelta(days=tage)).strftime("%Y-%m-%d")
    bis = NOW.strftime("%Y-%m-%d")
    q = urllib.parse.urlencode({
        "indicator": "Physical Flow", "periodType": "day", "timezone": "CET",
        "from": von, "to": bis, "pointKey": ",".join(punkte), "limit": -1,
    })
    rows = get_json("https://transparency.entsog.eu/api/v1/operationaldatas?" + q, timeout=120).get("operationaldatas", [])
    best = {}  # (Punkt, Richtung, Tag) -> höchster Wert der Betreiber
    for r in rows:
        try:
            v = float(str(r.get("value")).replace(",", "."))
        except (TypeError, ValueError):
            continue
        k = (r["pointKey"], r.get("directionKey"), r["periodFrom"][:10])
        best[k] = max(best.get(k, 0), v)
    return best


def summe_gruppe(best, pts, richtung, tag):
    w = [best[(p, richtung, tag)] for p in pts if (p, richtung, tag) in best]
    return sum(w) / 1e6 if w else None  # kWh/d -> GWh/d


def gruppen_auswertung(gruppen, mit_ausfuhr):
    """Wählt den neuesten Tag, für den alle (zuletzt gemeldeten) Gruppen Daten haben, damit die Summe nicht Tage mischt."""
    alle = sorted({p for pts in gruppen.values() for p in pts})
    best = entsog_tage(alle)
    tage = sorted({t for (_, _, t) in best})
    ein = {g: {t: summe_gruppe(best, pts, "entry", t) for t in tage} for g, pts in gruppen.items()}
    aus = {g: {t: summe_gruppe(best, pts, "exit", t) for t in tage} for g, pts in gruppen.items()}
    letzte = tage[-7:]
    # Regelmäßig meldende Gruppen bestimmen den "vollständigen" Tag; selten meldende (z. B. Frankreich) zählen als 0, damit der Tag nicht Tage zurückfällt
    aktiv = [g for g in gruppen if sum(ein[g][t] is not None for t in letzte) >= 5]
    selten = [g for g in gruppen if g not in aktiv and any(ein[g][t] is not None for t in letzte)]
    vollstaendig = [t for t in tage if all(ein[g][t] is not None for g in aktiv)]
    if not vollstaendig:
        raise ValueError("kein Tag mit vollständigen Meldungen")
    tag = vollstaendig[-1]
    out, verlauf = [], []
    for g in gruppen:
        e, a = ein[g].get(tag), aus[g].get(tag)
        out.append({"name": g, "einspeisung": round(e, 1) if e is not None else None,
                    "ausfuhr": round(a or 0.0, 1) if (mit_ausfuhr and e is not None) else None,
                    "netto": (round(e - ((a or 0) if mit_ausfuhr else 0), 1) or 0.0) if e is not None else None})
    for t in vollstaendig[-10:]:
        verlauf.append([t, round(sum(ein[g][t] - ((aus[g][t] or 0) if mit_ausfuhr else 0) for g in aktiv), 1)])
    return tag, out, verlauf, [g for g in gruppen if g not in aktiv and g not in selten], tage[-1]


def gas_pipeline():
    cfg = read_cfg("gas-punkte.json")
    tag, gr, verlauf, leer, neuester = gruppen_auswertung(cfg["pipeline"], True)
    return {"stand": stamp(), "einheit": "GWh/Tag", "tag": tag, "neuester_tag_in_daten": neuester, "gruppen": gr,
            "summe_einspeisung": round(sum(g["einspeisung"] or 0 for g in gr), 1), "summe_netto": round(sum(g["netto"] or 0 for g in gr), 1),
            "verlauf": verlauf, "ohne_daten": leer, "quelle": "ENTSOG Transparency Platform", "hinweis": cfg["hinweis"]}


def gas_lng():
    cfg = read_cfg("gas-punkte.json")
    tag, gr, verlauf, leer, neuester = gruppen_auswertung(cfg["lng"], False)
    return {"stand": stamp(), "einheit": "GWh/Tag", "tag": tag, "neuester_tag_in_daten": neuester, "terminals": gr,
            "summe": round(sum(g["einspeisung"] or 0 for g in gr), 1), "verlauf": verlauf, "ohne_daten": leer,
            "quelle": "ENTSOG Transparency Platform (Einspeisung ins Netz)"}


def read_cfg(name):
    with open(os.path.join(CFG, name), encoding="utf-8") as f:
        return json.load(f)


# ---------- Gasspeicher (GIE AGSI+) ----------
def firma_von(eic):
    """Firmen-EIC einer Anlage aus der AGSI+-Anlagenliste (bei mehreren Einträgen der aktuellste ohne Enddatum)."""
    with open(os.path.join(DATA, "agsi_anlagen.json"), encoding="utf-8") as f:
        liste = json.load(f)["roh"]
    treffer = [(fa.get("operational_end_date") or "9999", c["eic"]) for c in liste if c.get("country") == "DE" for fa in c.get("facilities", []) if fa["eic"] == eic]
    if not treffer:
        raise ValueError("Anlage nicht in der Liste: " + eic)
    return sorted(treffer)[-1][1]


def fl(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def gas_speicher():
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein GIE-Schlüssel hinterlegt (Secret GIE_API_KEY).", "deutschland": None, "brandenburg": []}
    h = {"x-key": key}
    von = (NOW - timedelta(days=30)).strftime("%Y-%m-%d")
    land = get_json(f"https://agsi.gie.eu/api?country=DE&from={von}&size=60", h)
    rows = land.get("data", [])
    if not rows:
        raise ValueError("AGSI+ lieferte keine Daten: " + str(land.get("message", ""))[:100])
    rows.sort(key=lambda r: r["gasDayStart"])
    letzte = rows[-1]
    out = {
        "stand": stamp(), "quelle": "GIE AGSI+ (agsi.gie.eu)",
        "deutschland": {
            "gastag": letzte["gasDayStart"], "fuellstand_prozent": float(letzte["full"]),
            "gas_twh": float(letzte["gasInStorage"]), "kapazitaet_twh": float(letzte["workingGasVolume"]),
            "einspeicherung_gwh": float(letzte["injection"]), "ausspeicherung_gwh": float(letzte["withdrawal"]),
            "verlauf": [[r["gasDayStart"], float(r["full"])] for r in rows],
            "fluss": [[r["gasDayStart"], fl(r["injection"]), fl(r["withdrawal"])] for r in rows[-14:]],
        },
        "brandenburg": [],
    }
    # Brandenburger Speicher aus config/brandenburg-speicher.json
    for a in read_cfg("brandenburg-speicher.json").get("speicher", []):
        url = f"https://agsi.gie.eu/api?country=DE&company={firma_von(a['eic'])}&facility={a['eic']}&from={von}&size=60"
        d = get_json(url, h).get("data", [])
        d.sort(key=lambda r: r["gasDayStart"])
        if d:
            l = d[-1]
            out["brandenburg"].append({"eic": a["eic"], "name": a.get("name") or a["eic"], "gastag": l["gasDayStart"],
                                       "fuellstand_prozent": float(l["full"]), "gas_twh": float(l["gasInStorage"]),
                                       "kapazitaet_twh": float(l["workingGasVolume"]),
                                       "verlauf": [[r["gasDayStart"], float(r["full"])] for r in d],
                                       "fluss": [[r["gasDayStart"], fl(r["injection"]), fl(r["withdrawal"])] for r in d[-14:]]})
    return out


# ---------- Gasspeicher Europa und einzelne Länder (AGSI+) ----------
EUROPA = [("EU", "continent=eu", "Europäische Union"), ("DE", "country=DE", "Deutschland"), ("NL", "country=NL", "Niederlande"),
          ("AT", "country=AT", "Österreich"), ("FR", "country=FR", "Frankreich"), ("IT", "country=IT", "Italien"),
          ("PL", "country=PL", "Polen"), ("CZ", "country=CZ", "Tschechien"), ("HU", "country=HU", "Ungarn"), ("ES", "country=ES", "Spanien"),
          ("BE", "country=BE", "Belgien"), ("DK", "country=DK", "Dänemark"), ("SK", "country=SK", "Slowakei"), ("RO", "country=RO", "Rumänien")]


def agsi_letzte(query, h, tage=10):
    von = (NOW - timedelta(days=tage)).strftime("%Y-%m-%d")
    d = get_json(f"https://agsi.gie.eu/api?{query}&from={von}&size=30", h, 60).get("data", [])
    d = [r for r in d if r.get("full") not in (None, "", "-")]
    d.sort(key=lambda r: r["gasDayStart"])
    return d


def gas_europa():
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein GIE-Schlüssel hinterlegt."}
    h = {"x-key": key}
    laender, fehler = [], []
    for code, q, name in EUROPA:
        try:
            d = agsi_letzte(q, h)
            if not d:
                fehler.append(code)
                continue
            l = d[-1]
            laender.append({"code": code, "name": name, "gastag": l["gasDayStart"], "fuellstand_prozent": fl(l["full"]),
                            "gas_twh": fl(l["gasInStorage"]), "kapazitaet_twh": fl(l["workingGasVolume"]),
                            "einspeicherung_gwh": fl(l["injection"]), "ausspeicherung_gwh": fl(l["withdrawal"])})
        except Exception as e:  # noqa: BLE001
            fehler.append(f"{code}: {str(e)[:60]}")
    if not laender:
        raise ValueError("keine Länderdaten: " + "; ".join(fehler))
    return {"stand": stamp(), "quelle": "GIE AGSI+ (agsi.gie.eu)", "laender": laender, "ohne_daten": fehler}


# ---------- Große Speicher in Deutschland einzeln (AGSI+) ----------
AUSSCHLUSS = ("VGS", "Zone", "Hub", "historical", "decommissioned", "aggregated", "GPL", "INNEXPOOL", "VSP", "Pool")


def gas_anlagen():
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein GIE-Schlüssel hinterlegt."}
    old = read("gas_anlagen.json", {})
    try:
        alt = datetime.strptime(old["stand"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        if NOW - alt < timedelta(hours=6) and old.get("anlagen") and not old.get("fehler"):
            return None  # viele Einzelabrufe, deshalb nur alle paar Stunden
    except (KeyError, ValueError):
        pass
    with open(os.path.join(DATA, "agsi_anlagen.json"), encoding="utf-8") as f:
        firmen = json.load(f)["roh"]
    kand, gesehen = [], set()
    for c in firmen:
        if c.get("country") != "DE":
            continue
        for f in c.get("facilities", []):
            ende = f.get("operational_end_date")
            if (ende and ende < NOW.strftime("%Y-%m-%d")) or f["eic"] in gesehen or any(w in f["name"] for w in AUSSCHLUSS):
                continue
            gesehen.add(f["eic"])
            kand.append((c["name"], c["eic"], f["eic"], f["name"]))
    h = {"x-key": key}
    out, fehler = [], 0
    for firma, ceic, feic, name in kand:
        try:
            d = agsi_letzte(f"country=DE&company={ceic}&facility={feic}", h)
            if d and fl(d[-1]["workingGasVolume"]) > 0:
                l = d[-1]
                out.append({"name": name.replace("UGS ", ""), "firma": firma.strip(), "gastag": l["gasDayStart"], "fuellstand_prozent": fl(l["full"]),
                            "gas_twh": fl(l["gasInStorage"]), "kapazitaet_twh": fl(l["workingGasVolume"]),
                            "einspeicherung_gwh": fl(l["injection"]), "ausspeicherung_gwh": fl(l["withdrawal"])})
        except Exception:  # noqa: BLE001
            fehler += 1
    if not out:
        raise ValueError("keine Anlagendaten")
    out.sort(key=lambda a: a["kapazitaet_twh"], reverse=True)
    return {"stand": stamp(), "quelle": "GIE AGSI+ (agsi.gie.eu)", "anlagen": out, "ohne_daten": fehler}


# ---------- Speicher im Umfeld Brandenburgs: Vorausschau mit Leistungsgrenze ----------
def gas_umfeld():
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein GIE-Schlüssel hinterlegt."}
    h = {"x-key": key}
    we = read("wetter.json", {})
    temps, tage, idx = we.get("brandenburg"), we.get("tage", []), we.get("heute_index", 7)
    anlagen, fehler = [], []
    for a in read_cfg("brandenburg-speicher.json").get("umfeld", []):
        try:
            d = agsi_letzte(f"country=DE&company={firma_von(a['eic'])}&facility={a['eic']}", h, 20)
            if not d:
                fehler.append(a["name"])
                continue
            l = d[-1]
            letzte = d[-7:]
            w7 = sum(fl(r["withdrawal"]) for r in letzte) / len(letzte)
            i7 = sum(fl(r["injection"]) for r in letzte) / len(letzte)
            kap = fl(l["workingGasVolume"])
            anlagen.append({"name": a["name"], "region": a.get("region", ""), "gastag": l["gasDayStart"], "fuellstand_prozent": fl(l["full"]),
                            "gas_twh": fl(l["gasInStorage"]), "kapazitaet_twh": kap, "ausspeicherung_gwh": fl(l["withdrawal"]), "einspeicherung_gwh": fl(l["injection"]),
                            "ausspeicherleistung_gwh": fl(l.get("withdrawalCapacity")), "einspeicherleistung_gwh": fl(l.get("injectionCapacity")),
                            "ausspeicherung_7t_gwh": round(w7, 1), "einspeicherung_7t_gwh": round(i7, 1),
                            "leistung_verlauf": [[r["gasDayStart"], fl(r.get("withdrawalCapacity")), fl(r["full"])] for r in d]})
        except Exception as e:  # noqa: BLE001
            fehler.append(f"{a['name']}: {str(e)[:60]}")
    if not anlagen:
        raise ValueError("keine Umfeld-Daten: " + "; ".join(fehler))
    stock = sum(a["gas_twh"] for a in anlagen)
    kap = sum(a["kapazitaet_twh"] for a in anlagen)
    grenz = []
    try:
        best = entsog_tage(["ITP-00096", "ITP-00497"], 10)
        for pk, nm in (("ITP-00096", "Mallnow (Polen–Deutschland, Brandenburg)"), ("ITP-00497", "GCP Gaz-System/ONTRAS (Polen–Deutschland)")):
            gestern = (NOW - timedelta(days=1)).strftime("%Y-%m-%d")
            tg = sorted({t for (p_, _, t) in best if p_ == pk and t <= gestern})[-7:]
            grenz.append({"name": nm, "tage": [[t, round(best.get((pk, "entry", t), 0) / 1e6, 1), round(best.get((pk, "exit", t), 0) / 1e6, 1)] for t in tg]})
    except Exception:  # noqa: BLE001
        grenz = []
    out = {"stand": stamp(), "quelle": "GIE AGSI+ (agsi.gie.eu)", "ohne_daten": fehler, "anlagen": anlagen, "grenzpunkte": grenz,
           "summe": {"gas_twh": round(stock, 2), "kapazitaet_twh": round(kap, 2), "fuellstand_prozent": round(stock / kap * 100, 1) if kap else None,
                     "ausspeicherung_7t_gwh": round(sum(a["ausspeicherung_7t_gwh"] for a in anlagen), 1),
                     "einspeicherung_7t_gwh": round(sum(a["einspeicherung_7t_gwh"] for a in anlagen), 1),
                     "ausspeicherleistung_gwh": round(sum(a["ausspeicherleistung_gwh"] for a in anlagen), 1)}}
    # Projektion: Ausspeicherung folgt dem Heizbedarf (Potsdam), gedeckelt durch die gemeldete Ausspeicherleistung je Anlage
    if temps and temps[idx:]:
        ref = [hdd(t) for t in temps[max(0, idx - 7):idx] if t is not None]
        ref = sum(ref) / len(ref) if ref else None
        ist = {a["name"]: a["gas_twh"] for a in anlagen}
        pro, engpass = [], 0
        for t in temps[idx:]:
            hh = hdd(t)
            faktor = (hh / ref) if (ref and ref > 0.5 and hh is not None) else 1.0
            tag_netto = 0.0
            gedeckelt = False
            for a in anlagen:
                wunsch = a["ausspeicherung_7t_gwh"] * faktor
                gren = a["ausspeicherleistung_gwh"]
                w = min(wunsch, gren) if gren > 0 else wunsch
                if gren > 0 and wunsch > gren:
                    gedeckelt = True
                n = w - a["einspeicherung_7t_gwh"]
                ist[a["name"]] = min(a["kapazitaet_twh"], max(0.0, ist[a["name"]] - n / 1000.0))
                tag_netto += n
            engpass += 1 if gedeckelt else 0
            pro.append(round(sum(ist.values()) / kap * 100, 1) if kap else None)
        out["projektion"] = [[tage[idx + k], v] for k, v in enumerate(pro)]
        out["engpass_tage"] = engpass
    return out


# ---------- Netzausfälle und Wartung (ENTSOG Urgent Market Messages) ----------
def gas_stoerungen():
    rows = get_json("https://transparency.entsog.eu/api/v1/urgentmarketmessages?limit=-1&balancingZoneKey=DE", timeout=120).get("urgentmarketmessages", [])
    heute = NOW.date()
    horizont = heute + timedelta(days=180)
    out = []
    for r in rows:
        if r.get("isLatestVersion") is False or str(r.get("eventStatus", "")).lower() in ("withdrawn", "cancelled"):
            continue
        try:
            von = datetime.fromisoformat(r["eventStart"]).date()
            bis = datetime.fromisoformat(r["eventStop"]).date() if r.get("eventStop") else None
        except (KeyError, TypeError, ValueError):
            continue
        if (bis and bis < heute) or von > horizont:
            continue
        try:
            nicht = float(r.get("unavailableCapacity")) / 1e6
        except (TypeError, ValueError):
            nicht = None
        try:
            tech = float(r.get("technicalCapacity")) / 1e6
        except (TypeError, ValueError):
            tech = None
        out.append({"betreiber": r.get("marketParticipantName"), "anlage": r.get("affectedAssetName"), "art": r.get("unavailabilityType"), "ereignis": r.get("eventType"),
                    "von": von.isoformat(), "bis": bis.isoformat() if bis else None, "nicht_verfuegbar_gwh": round(nicht, 1) if nicht is not None else None,
                    "technisch_gwh": round(tech, 1) if tech is not None else None, "richtung": r.get("direction"), "grund": r.get("unavailabilityReason"),
                    "hinweis": (r.get("remarks") or "")[:200], "aktiv_jetzt": von <= heute})
    # gleiche Meldungen verschiedener Netzbetreiber und Mehrfachmeldungen zusammenfassen
    seen, uniq = set(), []
    for x in out:
        k = (x["anlage"], x["art"], x["von"], x["bis"], x["nicht_verfuegbar_gwh"], x["richtung"])
        if k not in seen:
            seen.add(k)
            uniq.append(x)
    out = uniq
    out.sort(key=lambda x: (x["nicht_verfuegbar_gwh"] or 0), reverse=True)
    for x in out:
        v_ = datetime.fromisoformat(x["von"]).date()
        b_ = datetime.fromisoformat(x["bis"]).date() if x["bis"] else None
        # Dauerregel (z. B. Standardtext zu Auktionen über Jahre): Laufzeit über 90 Tage oder Beginn mehr als 30 Tage zurück
        x["dauer"] = bool((b_ and (b_ - v_).days > 90) or (heute - v_).days > 30)
    geplant = [x for x in out if str(x["art"]).lower().startswith("planned")]
    ungeplant = [x for x in out if str(x["art"]).lower().startswith("unplanned") and not x["dauer"]]
    dauerregeln = [x for x in out if str(x["art"]).lower().startswith("unplanned") and x["dauer"]]
    return {"stand": stamp(), "quelle": "ENTSOG Transparency Platform, Urgent Market Messages (Deutschland)", "anzahl": len(out), "geplant": len(geplant), "ungeplant": len(ungeplant),
            "dauerregeln": len(dauerregeln), "dauerregeln_summe_gwh": round(sum(x["nicht_verfuegbar_gwh"] or 0 for x in dauerregeln), 1),
            "ungeplant_summe_gwh": round(sum(x["nicht_verfuegbar_gwh"] or 0 for x in ungeplant), 1),
            "summe_nicht_verfuegbar_gwh": round(sum(x["nicht_verfuegbar_gwh"] or 0 for x in out), 1), "meldungen": out[:30]}


# ---------- Kraftstoffpreise (Tankerkönig, Brandenburg) ----------
def kraftstoff():
    key = os.environ.get("TANKERKOENIG_API_KEY", "").strip()
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein Tankerkönig-Schlüssel hinterlegt (Secret TANKERKOENIG_API_KEY).", "preise": None}
    cfg = read_cfg("tankstellen-zentren.json")
    stationen = {}
    for z in cfg["zentren"]:
        q = urllib.parse.urlencode({"lat": z["lat"], "lng": z["lng"], "rad": cfg["radius_km"], "sort": "dist", "type": "all", "apikey": key})
        d = get_json("https://creativecommons.tankerkoenig.de/json/list.php?" + q)
        if not d.get("ok"):
            raise ValueError(d.get("message", "Tankerkönig-Fehler"))
        for s in d.get("stations", []):
            stationen[s["id"]] = s
    preise = {}
    for sorte in ("diesel", "e5", "e10"):
        w = sorted(s[sorte] for s in stationen.values() if s.get("isOpen") and isinstance(s.get(sorte), (int, float)) and s[sorte] > 0)
        if w:
            preise[sorte] = {"min": w[0], "median": w[len(w) // 2], "max": w[-1], "anzahl": len(w)}
    old = read("kraftstoff.json", {})
    verlauf = [p for p in old.get("verlauf", []) if p[0] > (NOW - timedelta(days=14)).timestamp()]
    tag = int(NOW.replace(hour=0, minute=0, second=0, microsecond=0).timestamp())
    # Tagesmedian aller Läufe des UTC-Tags: Einzelmedians eines Laufs sammeln (verlauf_laeufe), Tagesmedian daraus bilden
    laeufe = {int(k): v for k, v in (old.get("laeufe_heute") or {}).items()} if old.get("laeufe_tag") == tag else {}
    if preise:
        laeufe[int(NOW.timestamp())] = {k: v["median"] for k, v in preise.items()}
        tagmed = {}
        for sorte in preise:
            w = sorted(l[sorte] for l in laeufe.values() if sorte in l)
            n = len(w)
            tagmed[sorte] = round((w[n // 2] if n % 2 else (w[n // 2 - 1] + w[n // 2]) / 2), 3)
        if verlauf and verlauf[-1][0] == tag:
            verlauf[-1] = [tag, tagmed]
        else:
            verlauf.append([tag, tagmed])
    return {"stand": stamp(), "preise": preise, "stationen": len(stationen), "verlauf": verlauf, "laeufe_tag": tag, "laeufe_heute": {str(k): v for k, v in laeufe.items()},
            "verlauf_hinweis": "verlauf = Tagesmedian (UTC-Tag) aus allen Läufen des Tages, der laufende Tag wird bei jedem Lauf aktualisiert",
            "quelle": "Tankerkönig.de (Markttransparenzstelle für Kraftstoffe), CC BY 4.0"}


# ---------- Rohöl (Brent) ----------
def yahoo_reihe(symbol, quelle, nachkomma=2):
    letzter_fehler = None
    for bereich in ("3mo", "6mo", "1mo"):
        try:
            d = get_json(f"https://query1.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}?range={bereich}&interval=1d", {"User-Agent": "Mozilla/5.0"}, 30)
            res = d["chart"]["result"][0]
            rows = [(datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d"), c) for t, c in zip(res.get("timestamp") or [], res["indicators"]["quote"][0].get("close") or []) if c is not None]
            meta = res.get("meta", {})
            if len(rows) >= 2:
                c, p = rows[-1][1], rows[-2][1]
                return {"stand": stamp(), "datum": rows[-1][0], "preis": round(c, nachkomma), "aenderung_prozent": round((c - p) / p * 100, 2),
                        "verlauf": [[d_, round(v, nachkomma)] for d_, v in rows[-60:]], "quelle": quelle}
            # Rückfall: aktueller Kurs und Vortagsschluss aus den Metadaten
            c, p = meta.get("regularMarketPrice"), meta.get("chartPreviousClose") or meta.get("previousClose")
            if c and p:
                verlauf = [[d_, round(v, nachkomma)] for d_, v in rows[-60:]]
                heute = datetime.fromtimestamp(meta.get("regularMarketTime", NOW.timestamp()), timezone.utc).strftime("%Y-%m-%d")
                return {"stand": stamp(), "datum": heute, "preis": round(c, nachkomma), "aenderung_prozent": round((c - p) / p * 100, 2),
                        "verlauf": verlauf, "quelle": quelle + ", Tageswert"}
            letzter_fehler = f"keine Kursdaten ({symbol}, {bereich})"
        except Exception as e:  # noqa: BLE001
            letzter_fehler = f"{type(e).__name__}: {e}"[:200]
    raise ValueError(letzter_fehler or "keine Kursdaten")


def gaspreis():
    return yahoo_reihe("TTF=F", "Yahoo Finance (TTF Erdgas-Future, Euro je MWh, verzögert)")


# ---------- LNG-Terminals: Tankfüllstand und Ausspeisung (GIE ALSI) ----------
def zahl(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return None


def alsi_zeile(r, name, firma=""):
    inv = r.get("inventory")
    inv_gwh = zahl(inv.get("gwh")) if isinstance(inv, dict) else zahl(inv)
    voll = zahl(r.get("full"))
    if voll is None:
        lng = zahl(inv.get("lng")) if isinstance(inv, dict) else None
        dtmi = zahl(r.get("dtmi"))
        voll = round(lng / dtmi * 100, 1) if lng is not None and dtmi else None
    return {"name": name, "firma": firma, "gastag": r.get("gasDayStart"), "fuellstand_prozent": voll,
            "inhalt_gwh": inv_gwh, "ausspeisung_gwh": zahl(r.get("sendOut")), "anlieferung_schiffe": zahl(r.get("dtmi"))}


def lng_tanks():
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein GIE-Schlüssel hinterlegt."}
    h = {"x-key": key}
    von = (NOW - timedelta(days=10)).strftime("%Y-%m-%d")

    def letzte(query):
        d = get_json(f"https://alsi.gie.eu/api?{query}&from={von}&size=30", h, 60).get("data", [])
        d = [r for r in d if r.get("inventory") or r.get("sendOut") not in (None, "", "-") or r.get("full") not in (None, "", "-")]
        d.sort(key=lambda r: r["gasDayStart"])
        return d

    lst = get_json("https://alsi.gie.eu/api/about?show=listing", h, 60)
    # Struktur: Liste von Firmen mit Anlagen (wie bei AGSI+), je mit Länderkennung
    firmen = lst if isinstance(lst, list) else next((v for v in lst.values() if isinstance(v, list)), [])
    terminals, de_roh = [], None
    d = letzte("country=DE")
    if d:
        de_roh = alsi_zeile(d[-1], "Deutschland gesamt")
        de_roh["verlauf"] = [[r["gasDayStart"], alsi_zeile(r, "")["fuellstand_prozent"]] for r in d]
    for c in firmen:
        if c.get("country") != "DE":
            continue
        for f in c.get("facilities", []):
            ende = f.get("operational_end_date")
            if ende and ende < NOW.strftime("%Y-%m-%d"):
                continue
            try:
                dd = letzte(f"country=DE&company={c['eic']}&facility={f['eic']}")
                if dd:
                    terminals.append(alsi_zeile(dd[-1], f["name"], c["name"].strip()))
            except Exception:  # noqa: BLE001
                pass
    if not terminals and not de_roh:
        roh = get_json(f"https://alsi.gie.eu/api?country=DE&from={von}&size=3", h, 60)
        raise ValueError("keine LNG-Daten, Zeile: " + json.dumps((roh.get("data") or [None])[0])[:600] + " | Firmen: " + str(len(firmen)))
    return {"stand": stamp(), "quelle": "GIE ALSI (alsi.gie.eu)", "deutschland": de_roh, "terminals": terminals}


def rohoel_yahoo():
    d = get_json("https://query1.finance.yahoo.com/v8/finance/chart/BZ%3DF?range=3mo&interval=1d", {"User-Agent": "Mozilla/5.0"}, 30)
    res = d["chart"]["result"][0]
    ts, close = res["timestamp"], res["indicators"]["quote"][0]["close"]
    rows = [(datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d"), c) for t, c in zip(ts, close) if c is not None]
    if len(rows) < 2:
        raise ValueError("keine Kursdaten")
    c, p = rows[-1][1], rows[-2][1]
    return {"stand": stamp(), "datum": rows[-1][0], "brent_usd": round(c, 2), "aenderung_prozent": round((c - p) / p * 100, 2),
            "verlauf": [[d_, round(v, 2)] for d_, v in rows[-60:]], "quelle": "Yahoo Finance (Brent Future BZ=F, verzögert)"}


def rohoel_stooq():
    txt = http("https://stooq.com/q/d/l/?s=cb.f&i=d", timeout=30)
    rows = [r for r in csv.DictReader(io.StringIO(txt)) if r.get("Close") not in (None, "", "null")]
    if len(rows) < 2:
        raise ValueError("keine Kursdaten, Antwort: " + txt[:80].replace("\n", " "))
    c, p = float(rows[-1]["Close"]), float(rows[-2]["Close"])
    return {"stand": stamp(), "datum": rows[-1]["Date"], "brent_usd": c, "aenderung_prozent": round((c - p) / p * 100, 2),
            "verlauf": [[r["Date"], float(r["Close"])] for r in rows[-60:]], "quelle": "stooq.com (Brent Future, verzögert)"}


def rohoel():
    try:
        return rohoel_yahoo()
    except Exception as e:  # noqa: BLE001
        print("Yahoo fehlgeschlagen:", e, file=sys.stderr)
        return rohoel_stooq()


# ---------- Wetter (Open-Meteo): Temperaturen für Heizbedarf ----------
STAEDTE_DE = [(52.52, 13.40), (53.55, 10.00), (50.94, 6.96), (48.14, 11.58), (50.11, 8.68), (51.34, 12.37)]  # Berlin, Hamburg, Köln, München, Frankfurt, Leipzig
POTSDAM = (52.39, 13.06)


def wetter():
    old = read("wetter.json", {})
    try:
        if old.get("stand") and not old.get("fehler") and old.get("wind_versucht") and (NOW - datetime.strptime(old["stand"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)) < timedelta(hours=3):
            return None  # frisch genug, Abrufe schonen
    except ValueError:
        pass
    orte = [POTSDAM] + STAEDTE_DE
    q = urllib.parse.urlencode({"latitude": ",".join(str(o[0]) for o in orte), "longitude": ",".join(str(o[1]) for o in orte),
                                "daily": "temperature_2m_mean", "past_days": 7, "forecast_days": 14, "timezone": "Europe/Berlin"})
    d = get_json("https://api.open-meteo.com/v1/forecast?" + q, timeout=60)
    if isinstance(d, dict):
        d = [d]
    tage = d[0]["daily"]["time"]
    bb = [round(v, 1) if v is not None else None for v in d[0]["daily"]["temperature_2m_mean"]]
    de = []
    for i in range(len(tage)):
        w = [x["daily"]["temperature_2m_mean"][i] for x in d[1:] if x["daily"]["temperature_2m_mean"][i] is not None]
        de.append(round(sum(w) / len(w), 1) if w else None)
    out = {"stand": stamp(), "tage": tage, "heute_index": 7, "brandenburg": bb, "deutschland": de,
           "quelle": "Open-Meteo.com (CC BY 4.0), Brandenburg = Potsdam, Deutschland = Mittel aus 6 Großstädten"}
    out["wind_versucht"] = True
    # Wind und Sonne (für Gaskraftwerke), getrennt abgesichert
    try:
        var = (read("wind_historie.json", {}) or {}).get("variable") or WIND_VARIANTEN[0]
        for v_ in ([var] + [x for x in WIND_VARIANTEN if x != var]):
            try:
                q2 = urllib.parse.urlencode({"latitude": ",".join(str(o[0]) for o in STAEDTE_DE), "longitude": ",".join(str(o[1]) for o in STAEDTE_DE),
                                             "daily": f"{v_},shortwave_radiation_sum", "past_days": 7, "forecast_days": 14, "timezone": "Europe/Berlin"})
                w = get_json("https://api.open-meteo.com/v1/forecast?" + q2, timeout=60)
                if isinstance(w, dict):
                    w = [w]
                n = len(w[0]["daily"]["time"])
                wl, sl = [], []
                for i in range(n):
                    a1 = [x["daily"][v_][i] for x in w if x["daily"][v_][i] is not None]
                    a2 = [x["daily"]["shortwave_radiation_sum"][i] for x in w if x["daily"]["shortwave_radiation_sum"][i] is not None]
                    wl.append(round(sum(a1) / len(a1), 2) if a1 else None)
                    sl.append(round(sum(a2) / len(a2), 2) if a2 else None)
                out["wind"], out["strahlung"], out["wind_variable"] = wl, sl, v_
                break
            except Exception:  # noqa: BLE001
                continue
    except Exception as e:  # noqa: BLE001
        out["wind_fehler"] = f"{type(e).__name__}: {e}"[:150]
    return out


# ---------- Füllstand im Jahresvergleich (AGSI+, Deutschland) ----------
def gas_historie():
    key = os.environ.get("GIE_API_KEY", "").strip()
    old = read("gas_historie.json", {})
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein GIE-Schlüssel hinterlegt."}
    if old.get("stand", "")[:10] == NOW.strftime("%Y-%m-%d") and not old.get("fehler") and old.get("jahre"):
        return None  # einmal pro Tag genügt
    von = f"{NOW.year - 6}-01-01"
    rows, page = [], 1
    while page <= 20:
        d = get_json(f"https://agsi.gie.eu/api?country=DE&from={von}&size=300&page={page}", {"x-key": key}, 90)
        rows += d.get("data", [])
        if page >= int(d.get("last_page", 1) or 1):
            break
        page += 1
    if not rows:
        raise ValueError("AGSI+ lieferte keine Verlaufsdaten")
    jahre = {}
    for r in rows:
        try:
            dt = datetime.strptime(r["gasDayStart"], "%Y-%m-%d")
            jahre.setdefault(dt.year, {})[dt.timetuple().tm_yday] = round(float(r["full"]), 1)
        except (ValueError, TypeError, KeyError):
            continue
    heute = NOW.year
    vorjahre = [y for y in range(heute - 5, heute) if y in jahre]
    band = []
    for t in range(1, 367):
        v = [jahre[y][t] for y in vorjahre if t in jahre[y]]
        band.append([t, min(v), max(v), round(sum(v) / len(v), 1)] if v else [t, None, None, None])
    return {"stand": stamp(), "quelle": "GIE AGSI+ (agsi.gie.eu)", "aktuelles_jahr": heute, "vorjahre": vorjahre,
            "jahre": {str(y): sorted([t, v] for t, v in jahre[y].items()) for y in [*vorjahre, heute] if y in jahre}, "band": band}


# ---------- Modell-Grundlagen: Historie der Speicher und Temperaturen ----------
def agsi_de_historie(key, ab_jahr=2018, extra=""):
    rows, page = [], 1
    while page <= 30:
        d = get_json(f"https://agsi.gie.eu/api?country=DE{extra}&from={ab_jahr}-01-01&size=300&page={page}", {"x-key": key}, 90)
        rows += d.get("data", [])
        if page >= int(d.get("last_page", 1) or 1):
            break
        page += 1
    out = {}
    for r in rows:
        try:
            out[r["gasDayStart"]] = {"full": float(r["full"]), "w": fl(r["withdrawal"]), "i": fl(r["injection"]), "wcap": fl(r.get("withdrawalCapacity")),
                                     "icap": fl(r.get("injectionCapacity")), "twh": fl(r["gasInStorage"]), "kap": fl(r["workingGasVolume"])}
        except (KeyError, ValueError, TypeError):
            continue
    return out


EXTREM_WINTER = tuple((f"{y}/{str(y + 1)[2:]}", f"{y}-11-01", f"{y + 1}-03-31") for y in range(2009, 2018))


def temp_extremwinter():
    """Reale Tagestemperaturen zweier kalter Winter (Deutschland, 6 Großstädte), einmal geladen und dann aus dem Cache."""
    cache = read("temp_extremwinter.json", {"winter": {}})
    w = cache.get("winter", {})
    for name, a, b in EXTREM_WINTER:
        if len(w.get(name, {})) >= 140:
            continue
        q = urllib.parse.urlencode({"latitude": ",".join(str(o[0]) for o in STAEDTE_DE), "longitude": ",".join(str(o[1]) for o in STAEDTE_DE),
                                    "start_date": a, "end_date": b, "daily": "temperature_2m_mean", "timezone": "Europe/Berlin"})
        d = get_json("https://archive-api.open-meteo.com/v1/archive?" + q, timeout=120)
        if isinstance(d, dict):
            d = [d]
        tage = {}
        for i, t in enumerate(d[0]["daily"]["time"]):
            v = [x["daily"]["temperature_2m_mean"][i] for x in d if x["daily"]["temperature_2m_mean"][i] is not None]
            if v:
                tage[t] = round(sum(v) / len(v), 2)
        w[name] = tage
    write("temp_extremwinter.json", {"stand": stamp(), "quelle": "Open-Meteo Archiv (CC BY 4.0), Mittel aus 6 Großstädten", "winter": w})
    return {"winter": w}


def temp_historie():
    """Tagesmitteltemperatur Deutschland (Mittel aus 6 Großstädten), wächst bei jedem Lauf nur um die neuen Tage."""
    old = read("temp_historie.json", {"tage": {}})
    tage = old.get("tage", {})
    bis = (NOW - timedelta(days=7)).date()
    start = (datetime.strptime(max(tage), "%Y-%m-%d").date() + timedelta(days=1)) if tage else datetime(2018, 1, 1).date()
    while start <= bis:
        ende = min(bis, start + timedelta(days=730))
        q = urllib.parse.urlencode({"latitude": ",".join(str(o[0]) for o in STAEDTE_DE), "longitude": ",".join(str(o[1]) for o in STAEDTE_DE),
                                    "start_date": start.isoformat(), "end_date": ende.isoformat(), "daily": "temperature_2m_mean", "timezone": "Europe/Berlin"})
        d = get_json("https://archive-api.open-meteo.com/v1/archive?" + q, timeout=120)
        if isinstance(d, dict):
            d = [d]
        zeit = d[0]["daily"]["time"]
        for i, t in enumerate(zeit):
            w = [x["daily"]["temperature_2m_mean"][i] for x in d if x["daily"]["temperature_2m_mean"][i] is not None]
            if w:
                tage[t] = round(sum(w) / len(w), 2)
        start = ende + timedelta(days=1)
    write("temp_historie.json", {"stand": stamp(), "quelle": "Open-Meteo Archiv (CC BY 4.0), Mittel aus 6 Großstädten", "tage": tage})
    return tage


# ---------- Verstromung: Erdgas-Stromerzeugung (SMARD) und Wind/Sonne (Open-Meteo) ----------
WIND_VARIANTEN = ("wind_speed_10m_mean", "wind_speed_10m_max")


def smard_erdgas_tage():
    """Tägliche Stromerzeugung aus Erdgas in Deutschland (MWh), seit 2018, wächst nur um neue Tage."""
    alt = read("erdgasstrom_historie.json", {"tage": {}})
    tage = alt.get("tage", {})
    idx = get_json(f"{SMARD}/4071/DE/index_day.json")["timestamps"]
    for ts in idx:
        jahr = datetime.fromtimestamp(ts / 1000 + 43200, timezone.utc).year
        if jahr < 2018:
            continue
        have = sum(1 for k in tage if k.startswith(str(jahr)))
        if jahr < NOW.year and have >= 360:
            continue
        rows = get_json(f"{SMARD}/4071/DE/4071_DE_day_{ts}.json", timeout=90).get("series", [])
        for t, v in rows:
            if v is not None:
                tage[datetime.fromtimestamp(t / 1000 + 43200, timezone.utc).strftime("%Y-%m-%d")] = round(v)
    write("erdgasstrom_historie.json", {"stand": stamp(), "einheit": "MWh pro Tag", "quelle": "Bundesnetzagentur | SMARD.de, CC BY 4.0", "tage": tage})
    return tage


def wind_historie():
    """Tagesmittel Windgeschwindigkeit (m/s) und Strahlungssumme (MJ/m²), Mittel aus 6 Großstädten, wächst nur um neue Tage."""
    alt = read("wind_historie.json", {"tage": {}})
    tage, variable = alt.get("tage", {}), alt.get("variable")
    bis = (NOW - timedelta(days=7)).date()
    start = (datetime.strptime(max(tage), "%Y-%m-%d").date() + timedelta(days=1)) if tage else datetime(2018, 1, 1).date()
    while start <= bis:
        ende = min(bis, start + timedelta(days=730))
        d = None
        for var in ([variable] if variable else WIND_VARIANTEN):
            q = urllib.parse.urlencode({"latitude": ",".join(str(o[0]) for o in STAEDTE_DE), "longitude": ",".join(str(o[1]) for o in STAEDTE_DE),
                                        "start_date": start.isoformat(), "end_date": ende.isoformat(), "daily": f"{var},shortwave_radiation_sum", "timezone": "Europe/Berlin"})
            try:
                d = get_json("https://archive-api.open-meteo.com/v1/archive?" + q, timeout=120)
                variable = var
                break
            except Exception as e:  # noqa: BLE001
                d = None
                letzter = f"{type(e).__name__}: {e}"[:150]
        if d is None:
            raise ValueError("Windverlauf nicht abrufbar: " + letzter)
        if isinstance(d, dict):
            d = [d]
        zeit = d[0]["daily"]["time"]
        for i, t in enumerate(zeit):
            w = [x["daily"][variable][i] for x in d if x["daily"].get(variable, [None] * (i + 1))[i] is not None]
            s = [x["daily"]["shortwave_radiation_sum"][i] for x in d if x["daily"]["shortwave_radiation_sum"][i] is not None]
            if w and s:
                tage[t] = [round(sum(w) / len(w), 2), round(sum(s) / len(s), 2)]
        start = ende + timedelta(days=1)
    write("wind_historie.json", {"stand": stamp(), "variable": variable, "quelle": "Open-Meteo Archiv (CC BY 4.0), Mittel aus 6 Großstädten", "tage": tage})
    return tage, variable


# ---------- Weitere Einflussfaktoren: SMARD-Reihen, Preis, Pegel, Industrie, Europa-Wetter ----------
def smard_reihe(fid, region, datei, mittel=False):
    """Tägliche SMARD-Reihe seit 2018 (MWh je Tag bzw. Mittel für Preise), wächst nur um neue Tage."""
    alt = read(datei, {"tage": {}})
    tage = alt.get("tage", {})
    idx = get_json(f"{SMARD}/{fid}/{region}/index_day.json")["timestamps"]
    for ts in idx:
        jahr = datetime.fromtimestamp(ts / 1000 + 43200, timezone.utc).year
        if jahr < 2018:
            continue
        have = sum(1 for k in tage if k.startswith(str(jahr)))
        if jahr < NOW.year and have >= 360:
            continue
        rows = get_json(f"{SMARD}/{fid}/{region}/{fid}_{region}_day_{ts}.json", timeout=90).get("series", [])
        for t, v in rows:
            if v is not None:
                tage[datetime.fromtimestamp(t / 1000 + 43200, timezone.utc).strftime("%Y-%m-%d")] = round(v, 2)
    write(datei, {"stand": stamp(), "einheit": "Euro je MWh" if mittel else "MWh pro Tag", "quelle": "Bundesnetzagentur | SMARD.de, CC BY 4.0", "tage": tage})
    return tage


def smard_kohle_tage():
    a = smard_reihe(1223, "DE", "braunkohle_historie.json")
    b = smard_reihe(4069, "DE", "steinkohle_historie.json")
    return {t: a.get(t, 0) + b.get(t, 0) for t in set(a) & set(b)}


def ttf_historie():
    preise = {}
    for q in ("range=10y&interval=1d", "range=max&interval=1wk"):
        try:
            d = get_json("https://query1.finance.yahoo.com/v8/finance/chart/TTF%3DF?" + q, {"User-Agent": "Mozilla/5.0"}, 60)
            res = d["chart"]["result"][0]
            preise = {datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d"): c for t, c in zip(res.get("timestamp") or [], res["indicators"]["quote"][0].get("close") or []) if c is not None}
        except Exception:  # noqa: BLE001
            preise = {}
        if len(preise) >= 400:
            break
    if len(preise) < 400:
        raise ValueError(f"zu wenig TTF-Daten ({len(preise)})")
    # Lücken (Wochenende) auffüllen, damit jeder Kalendertag einen Wert hat
    tage, last = {}, None
    d0 = datetime.strptime(min(preise), "%Y-%m-%d").date()
    d1 = datetime.strptime(max(preise), "%Y-%m-%d").date()
    k = d0
    while k <= d1:
        s = k.isoformat()
        if s in preise:
            last = preise[s]
        if last is not None:
            tage[s] = round(last, 2)
        k += timedelta(days=1)
    return tage


def faktoren_extra():
    out = {"stand": stamp()}
    # Rheinpegel Kaub (Kühlwasser, Kohle-Logistik)
    try:
        m = get_json("https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/KAUB/W/measurements.json?start=P30D", timeout=60)
        werte = [x["value"] for x in m if x.get("value") is not None]
        aktuell = get_json("https://www.pegelonline.wsv.de/webservices/rest-api/v2/stations/KAUB/W/currentmeasurement.json", timeout=60)
        out["rhein"] = {"pegel_cm": aktuell.get("value"), "zustand": aktuell.get("stateMnwMhw"), "min_30t": min(werte) if werte else None, "max_30t": max(werte) if werte else None,
                        "zeit": aktuell.get("timestamp"), "quelle": "Pegelonline (WSV), Pegel Kaub"}
    except Exception as e:  # noqa: BLE001
        out["rhein"] = {"fehler": f"{type(e).__name__}: {e}"[:120]}
    # Industrieproduktion Deutschland (Eurostat, monatlich, Index 2021=100)
    try:
        d = get_json("https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/sts_inpr_m?format=JSON&lang=EN&geo=DE&nace_r2=B-D&s_adj=SCA&unit=I21&sinceTimePeriod=2024-01", timeout=60)
        zeit = d["dimension"]["time"]["category"]["index"]
        werte = {t: d["value"].get(str(i)) for t, i in zeit.items()}
        werte = {t: v for t, v in werte.items() if v is not None}
        ts = sorted(werte)
        letzter = ts[-1]
        vj = f"{int(letzter[:4]) - 1}{letzter[4:]}"
        out["industrie"] = {"monat": letzter, "index": round(werte[letzter], 1), "vorjahr": round(werte[vj], 1) if vj in werte else None,
                            "verlauf": [[t, round(werte[t], 1)] for t in ts[-12:]], "quelle": "Eurostat, Produktion im produzierenden Gewerbe (saisonbereinigt, 2021=100)"}
    except Exception as e:  # noqa: BLE001
        out["industrie"] = {"fehler": f"{type(e).__name__}: {e}"[:120]}
    # Wetter in Nachbarländern (Heizbedarf dort, Wettbewerb um LNG)
    try:
        orte = [("Frankreich", 48.85, 2.35), ("Polen", 52.23, 21.01), ("Niederlande", 52.37, 4.90), ("Österreich", 48.21, 16.37), ("Italien", 41.90, 12.50)]
        q = urllib.parse.urlencode({"latitude": ",".join(str(o[1]) for o in orte), "longitude": ",".join(str(o[2]) for o in orte), "daily": "temperature_2m_mean",
                                    "past_days": 7, "forecast_days": 7, "timezone": "Europe/Berlin"})
        w = get_json("https://api.open-meteo.com/v1/forecast?" + q, timeout=60)
        if isinstance(w, dict):
            w = [w]
        liste = []
        for o, x in zip(orte, w):
            t = x["daily"]["temperature_2m_mean"]
            vor, nach = [v for v in t[:7] if v is not None], [v for v in t[7:] if v is not None]
            if vor and nach:
                liste.append({"land": o[0], "temp_naechste_7": round(sum(nach) / len(nach), 1), "temp_letzte_7": round(sum(vor) / len(vor), 1)})
        out["nachbarn_wetter"] = liste
    except Exception as e:  # noqa: BLE001
        out["nachbarn_wetter"] = []
        out["nachbarn_wetter_fehler"] = f"{type(e).__name__}: {e}"[:120]
    return out


# ---------- Einfluss des Auslands: Importe und Wetter der Nachbarländer seit 2019 ----------
NACHBARN = [("Frankreich", 48.85, 2.35), ("Polen", 52.23, 21.01), ("Niederlande", 52.37, 4.90), ("Österreich", 48.21, 16.37), ("Italien", 41.90, 12.50)]


def nachbarn_temp_historie():
    alt = read("nachbarn_temp_historie.json", {"tage": {}})
    tage = alt.get("tage", {})
    bis = (NOW - timedelta(days=7)).date()
    start = (datetime.strptime(max(tage), "%Y-%m-%d").date() + timedelta(days=1)) if tage else datetime(2019, 1, 1).date()
    while start <= bis:
        ende = min(bis, start + timedelta(days=730))
        q = urllib.parse.urlencode({"latitude": ",".join(str(o[1]) for o in NACHBARN), "longitude": ",".join(str(o[2]) for o in NACHBARN),
                                    "start_date": start.isoformat(), "end_date": ende.isoformat(), "daily": "temperature_2m_mean", "timezone": "Europe/Berlin"})
        d = get_json("https://archive-api.open-meteo.com/v1/archive?" + q, timeout=120)
        if isinstance(d, dict):
            d = [d]
        for i, t in enumerate(d[0]["daily"]["time"]):
            w = [x["daily"]["temperature_2m_mean"][i] for x in d if x["daily"]["temperature_2m_mean"][i] is not None]
            if w:
                tage[t] = round(sum(w) / len(w), 2)
        start = ende + timedelta(days=1)
    write("nachbarn_temp_historie.json", {"stand": stamp(), "quelle": "Open-Meteo Archiv (CC BY 4.0), Mittel aus Paris, Warschau, Amsterdam, Wien, Rom", "tage": tage})
    return tage


def entsog_jahre(punkte, ab=2019):
    """Tageswerte (Physical Flow) je Punkt und Richtung seit dem Jahr ab, höchster Wert der Betreiber."""
    best = {}
    for y in range(ab, NOW.year + 1):
        von = f"{y}-01-01"
        bis = min(f"{y}-12-31", NOW.strftime("%Y-%m-%d"))
        q = urllib.parse.urlencode({"indicator": "Physical Flow", "periodType": "day", "timezone": "CET", "from": von, "to": bis, "pointKey": ",".join(punkte), "limit": -1})
        try:
            rows = get_json("https://transparency.entsog.eu/api/v1/operationaldatas?" + q, timeout=240).get("operationaldatas", [])
        except Exception:  # noqa: BLE001
            continue
        for r in rows:
            try:
                v = float(str(r.get("value")).replace(",", "."))
            except (TypeError, ValueError):
                continue
            k = (r["pointKey"], r.get("directionKey"), r["periodFrom"][:10])
            best[k] = max(best.get(k, 0), v)
    return best


def auslandseinfluss():
    old = read("auslandseinfluss.json", {})
    try:
        alt = datetime.strptime(old["stand"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        if NOW - alt < timedelta(hours=20) and old.get("koeff_nachbarn") is not None and not old.get("fehler"):
            return None
    except (KeyError, ValueError):
        pass
    import modell
    cfg = read_cfg("gas-punkte.json")
    gruppen = {**cfg["pipeline"], **{"LNG " + k: v for k, v in cfg["lng"].items()}}
    alle = sorted({p for pts in gruppen.values() for p in pts})
    best = entsog_jahre(alle)
    tage = sorted({t for (_, _, t) in best})
    pipe_g = list(cfg["pipeline"])
    netto = {}
    for t in tage:
        ok = all(any((p, "entry", t) in best for p in cfg["pipeline"][g]) for g in ("Norwegen", "Niederlande", "Belgien"))
        if not ok:
            continue
        n = 0.0
        for g in pipe_g:
            e = sum(best.get((p, "entry", t), 0) for p in cfg["pipeline"][g]) / 1e6
            a = sum(best.get((p, "exit", t), 0) for p in cfg["pipeline"][g]) / 1e6
            n += e - a
        lng = sum(best.get((p, "entry", t), 0) for pts in cfg["lng"].values() for p in pts) / 1e6
        netto[t] = n + lng
    merke_nettoimport("entsog", netto, "ENTSOG Transparency Platform: Pipeline netto (Einspeisung minus Ausfuhr) plus LNG, nur Tage mit vollständigen Hauptpunkten")
    tempde = read("temp_historie.json", {}).get("tage", {})
    nb = nachbarn_temp_historie()
    X, y, zeilen = [], [], {}
    for t, v in netto.items():
        m = int(t[5:7])
        if (m >= 11 or m <= 3) and t in tempde and t in nb:
            hd_de, hd_nb = max(0.0, 15 - tempde[t]), max(0.0, 15 - nb[t])
            X.append([1.0, hd_de, hd_nb])
            y.append(v)
            saison = int(t[:4]) if m >= 11 else int(t[:4]) - 1
            zeilen.setdefault(saison, []).append((v, hd_de, hd_nb))
    if len(y) < 200:
        raise ValueError(f"zu wenig Tage ({len(y)})")
    coef, se, r2 = modell.ols_se(X, y)
    t_nb = coef[2] / se[2] if se[2] else 0.0
    t_de = coef[1] / se[1] if se[1] else 0.0
    tab = [{"winter": f"{s}/{str(s + 1)[2:]}", "netto_gwh": round(sum(z[0] for z in v) / len(v)), "hdd_de": round(sum(z[1] for z in v) / len(v), 1), "hdd_nachbarn": round(sum(z[2] for z in v) / len(v), 1), "tage": len(v)}
           for s, v in sorted(zeilen.items()) if len(v) > 60]
    return {"stand": stamp(), "quelle": "ENTSOG (Importe), Open-Meteo (Wetter)", "n": len(y), "r2": round(r2, 2),
            "koeff_nachbarn": round(coef[2], 1), "t_nachbarn": round(t_nb, 1), "koeff_de": round(coef[1], 1), "t_de": round(t_de, 1),
            "belegt": bool(coef[2] < 0 and t_nb < -2.0), "winter": tab,
            "kaltwelle_delta_hdd": 5.0, "effekt_kaltwelle_gwh": round(coef[2] * 5.0, 0)}


# ---------- Verbraucherpreise und Gaspreis (Eurostat HICP, Deutschland) ----------
def verbraucherpreise():
    old = read("verbraucherpreise.json", {})
    try:
        alt = datetime.strptime(old["stand"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        if NOW - alt < timedelta(hours=20) and old.get("reihe") and not old.get("fehler"):
            return None
    except (KeyError, ValueError):
        pass

    def hicp(coicop):
        d = get_json(f"https://ec.europa.eu/eurostat/api/dissemination/statistics/1.0/data/prc_hicp_manr?format=JSON&lang=EN&geo=DE&coicop={coicop}&sinceTimePeriod=2017-01", timeout=90)
        idx = d["dimension"]["time"]["category"]["index"]
        return {t: d["value"].get(str(i)) for t, i in idx.items() if d["value"].get(str(i)) is not None}

    food, gesamt, energie = hicp("CP01"), hicp("CP00"), hicp("CP045")
    tage = ttf_historie()
    monat = {}
    for t, v in tage.items():
        monat.setdefault(t[:7], []).append(v)
    ttf = {m: sum(v) / len(v) for m, v in monat.items()}

    def verschiebe(m, k):
        y, mm = int(m[:4]), int(m[5:]) + k
        while mm < 1:
            mm += 12
            y -= 1
        while mm > 12:
            mm -= 12
            y += 1
        return f"{y}-{mm:02d}"

    yoy = {m: (ttf[m] / ttf[verschiebe(m, -12)] - 1) * 100 for m in ttf if verschiebe(m, -12) in ttf and ttf[verschiebe(m, -12)] > 0}

    def korr(a, b):
        n = len(a)
        ma, mb = sum(a) / n, sum(b) / n
        sa, sb = sum((x - ma) ** 2 for x in a) ** 0.5, sum((x - mb) ** 2 for x in b) ** 0.5
        return sum((x - ma) * (y - mb) for x, y in zip(a, b)) / (sa * sb) if sa and sb else None

    kor = {}
    for name, s in (("nahrung", food), ("gesamt", gesamt)):
        liste = []
        for lag in (0, 3, 6, 9, 12):
            xs, ys = [], []
            for m in s:
                k = verschiebe(m, -lag)
                if k in yoy:
                    xs.append(yoy[k])
                    ys.append(s[m])
            liste.append([lag, round(korr(xs, ys), 2) if len(xs) > 20 else None, len(xs)])
        kor[name] = liste
    letzter = max(food)
    aktuell_ttf_monat = max(ttf)
    yoy_jetzt = yoy.get(aktuell_ttf_monat)
    # Vergleichsfälle: Monate mit ähnlicher Gaspreis-Jahresänderung wie jetzt, und was die Lebensmittelinflation danach tat
    analog = {"anzahl": 0}
    if yoy_jetzt is not None:
        toleranz = abs(yoy_jetzt) * 0.3 + 15
        monate = [m for m in yoy if m != aktuell_ttf_monat and abs(yoy[m] - yoy_jetzt) <= toleranz and m in food]
        for k in (6, 9, 12):
            d = sorted(food[verschiebe(m, k)] - food[m] for m in monate if verschiebe(m, k) in food)
            analog[f"k{k}"] = {"median": round(d[len(d) // 2], 1), "min": round(d[0], 1), "max": round(d[-1], 1), "n": len(d)} if d else None
        analog["anzahl"] = len(monate)
        analog["monate"] = sorted(monate)[:30]
        analog["toleranz_prozentpunkte"] = round(toleranz)
    spitze_ttf = max((m for m in ttf if "2021" <= m[:4] <= "2023"), key=lambda m: ttf[m], default=None)
    spitze_food = max((m for m in food if "2021" <= m[:4] <= "2024"), key=lambda m: food[m], default=None)
    reihe = [{"m": m, "ttf": round(ttf[m], 1) if m in ttf else None, "nahrung": food.get(m), "gesamt": gesamt.get(m), "energie": energie.get(m)} for m in sorted(set(food) | set(ttf)) if m >= "2018-01"]
    return {"stand": stamp(), "quelle": "Eurostat HICP Deutschland (Jahresrate), Yahoo Finance (TTF)", "letzter_monat": letzter,
            "aktuell": {"nahrung": food[letzter], "gesamt": gesamt.get(letzter), "energie": energie.get(letzter)},
            "ttf_aktuell": round(ttf[aktuell_ttf_monat], 1), "ttf_monat": aktuell_ttf_monat, "ttf_yoy": round(yoy_jetzt) if yoy_jetzt is not None else None,
            "korrelation": kor, "analog": analog,
            "episode": {"ttf_spitze_monat": spitze_ttf, "ttf_spitze": round(ttf[spitze_ttf]) if spitze_ttf else None, "nahrung_spitze_monat": spitze_food, "nahrung_spitze": food.get(spitze_food) if spitze_food else None,
                        "verzug_monate": ((int(spitze_food[:4]) - int(spitze_ttf[:4])) * 12 + int(spitze_food[5:]) - int(spitze_ttf[5:])) if spitze_food and spitze_ttf else None},
            "reihe": reihe}


def preisanalyse(hist):
    """Zusammenhang zwischen TTF-Preis und Einspeicherung im Sommer (Apr-Okt) je Jahr, und wo der Preis jetzt im Verhältnis zur Historie steht."""
    preise = {}
    notiz = []

    def holen(q):
        d = get_json("https://query1.finance.yahoo.com/v8/finance/chart/TTF%3DF?" + q, {"User-Agent": "Mozilla/5.0"}, 60)
        res = d["chart"]["result"][0]
        ts, cl = res.get("timestamp") or [], res["indicators"]["quote"][0].get("close") or []
        notiz.append(f"{q[:28]}: {len(ts)} Zeitpunkte")
        return {datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%d"): c for t, c in zip(ts, cl) if c is not None}

    for q in ("range=10y&interval=1d", "range=max&interval=1wk"):
        try:
            preise = holen(q)
        except Exception as e:  # noqa: BLE001
            notiz.append(f"{q[:20]}: {type(e).__name__}")
            preise = {}
        if len(preise) >= 400:
            break
    if len(preise) < 400:
        # Jahr für Jahr abholen, falls große Zeiträume nicht geliefert werden
        preise = {}
        for y in range(2018, NOW.year + 1):
            try:
                p1 = int(datetime(y, 1, 1, tzinfo=timezone.utc).timestamp())
                p2 = int(min(datetime(y + 1, 1, 1, tzinfo=timezone.utc).timestamp(), NOW.timestamp()))
                preise.update(holen(f"period1={p1}&period2={p2}&interval=1d"))
            except Exception as e:  # noqa: BLE001
                notiz.append(f"{y}: {type(e).__name__}")
    if len(preise) < 400:
        raise ValueError(f"zu wenig Preisdaten ({len(preise)}): " + "; ".join(notiz)[:400])
    jahre = []
    for y in range(2018, NOW.year + 1):
        sp = [v for t, v in preise.items() if t.startswith(str(y)) and 4 <= int(t[5:7]) <= 10]
        ei = [h["i"] for t, h in hist.items() if t.startswith(str(y)) and 4 <= int(t[5:7]) <= 10]
        if len(sp) > 100 and len(ei) > 100:
            jahre.append({"jahr": y, "ttf_mittel": round(sum(sp) / len(sp), 1), "einspeicherung_mittel_gwh": round(sum(ei) / len(ei)), "tage": len(ei)})
    n = len(jahre)
    r = None
    if n >= 4:
        xs, ys = [j["ttf_mittel"] for j in jahre], [j["einspeicherung_mittel_gwh"] for j in jahre]
        mx, my = sum(xs) / n, sum(ys) / n
        sx = sum((x - mx) ** 2 for x in xs) ** 0.5
        sy = sum((y - my) ** 2 for y in ys) ** 0.5
        r = round(sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / (sx * sy), 2) if sx and sy else None
    alle = sorted(preise.values())
    aktuell = preise[max(preise)]
    perz = round(sum(1 for v in alle if v <= aktuell) / len(alle) * 100)
    vor30 = [v for t, v in sorted(preise.items())][-31]
    return {"stand": stamp(), "quelle": "Yahoo Finance (TTF) und GIE AGSI+", "jahre": jahre, "korrelation": r, "anzahl_jahre": n, "ttf_aktuell": round(aktuell, 1),
            "perzentil_seit_2018": perz, "aenderung_30_tage_prozent": round((aktuell - vor30) / vor30 * 100, 1), "ttf_median_seit_2018": round(alle[len(alle) // 2], 1)}


def kaelte_ensemble(res):
    """Wahrscheinlichkeit je Woche, dass das Wochenmittel der Temperatur (Mittel aus 6 Großstädten, wie im Gasmodell) unter der
    Schwelle des Szenarios "kalt" liegt: Wochen-Normal (Mittel seit 2018, gleiche Kalendertage) + Abweichung des Kalt-Szenarios.
    Quelle: Open-Meteo Ensemble, ECMWF IFS 0,25 Grad, 51 Läufe, 15 Tage."""
    off = float(res["szenarien"]["kalt"]["abweichung_c"])
    q = urllib.parse.urlencode({"latitude": ",".join(str(o[0]) for o in STAEDTE_DE), "longitude": ",".join(str(o[1]) for o in STAEDTE_DE),
                                "daily": "temperature_2m_mean", "models": "ecmwf_ifs025", "forecast_days": 16, "timezone": "Europe/Berlin"})
    d = get_json("https://ensemble-api.open-meteo.com/v1/ensemble?" + q, timeout=90)
    if isinstance(d, dict):
        d = [d]
    zeit = d[0]["daily"]["time"]
    keys = [k for k in d[0]["daily"] if k.startswith("temperature_2m_mean") and k != "temperature_2m_mean"] or ["temperature_2m_mean"]
    laeufe = []
    for k in keys:
        reihe = []
        for i in range(len(zeit)):
            w = [x["daily"][k][i] for x in d if x["daily"].get(k) and x["daily"][k][i] is not None]
            reihe.append(sum(w) / len(w) if len(w) == len(d) else None)
        laeufe.append(reihe)
    hist = read("temp_historie.json", {}).get("tage", {})
    wochen = []
    for a, b in ((0, 7), (7, 14)):
        tage = zeit[a:b]
        norm = []
        for t in tage:
            md = t[5:]
            w = [v for t2, v in hist.items() if t2[5:] == md and t2[:4] >= "2018" and t2[:4] < t[:4]]
            if w:
                norm.append(sum(w) / len(w))
        if len(norm) < 5:
            continue
        normal = sum(norm) / len(norm)
        schwelle = normal + off
        mittel = []
        for r in laeufe:
            seg = r[a:b]
            if all(v is not None for v in seg):
                mittel.append(sum(seg) / len(seg))
        if len(mittel) < 10:
            continue
        mittel.sort()
        n = len(mittel)
        wochen.append({"von": tage[0], "bis": tage[-1], "laeufe": n, "normal_c": round(normal, 1), "schwelle_kalt_c": round(schwelle, 1),
                       "median_prognose_c": round(mittel[n // 2], 1), "p10_c": round(mittel[int(0.1 * (n - 1))], 1), "p90_c": round(mittel[int(0.9 * (n - 1))], 1),
                       "p_kalt": round(sum(1 for m in mittel if m < schwelle) / n, 2), "p_unter_normal": round(sum(1 for m in mittel if m < normal) / n, 2)})
    if not wochen:
        raise ValueError("Ensemble ohne verwertbare Wochen")
    return {"stand": stamp(), "wochen": wochen, "schwelle_text": f"Kalt = Wochenmittel mindestens {abs(off):.1f} °C unter dem Normal der Woche (Abweichung des Szenarios kalt)",
            "kalt_abweichung_c": round(off, 1), "modell": "ECMWF IFS 0,25 Grad Ensemble, 51 Läufe (Open-Meteo, CC BY 4.0)",
            "hinweis": "Wahrscheinlichkeit gilt je Woche; das Szenario kalt meint einen ganzen Winter, daher ist p_kalt ein vorsichtiges Frühsignal. Langfrist (45 Tage) nicht eingebaut."}


def vorausschau_zusatz(res):
    """Zusatzfelder für die Gas-Ampel: Anzahl Winter mit Leerlauf bzw. unter 30 % am Zieltag; Kälte-Wahrscheinlichkeit aus dem Ensemble."""
    try:
        w = (res.get("risiko") or {}).get("winter") or []
        n = len(w)
        if n:
            leer = sum(1 for x in w if x.get("leer"))
            u30 = sum(1 for x in w if x.get("ziel") is not None and x["ziel"] < 30)
            res["leer_winter"] = f"{leer} von {n} Wintern läuft leer"
            res["leer_winter_anzahl"] = leer
            res["unter30_winter"] = f"{u30} von {n} Wintern liegt am 1. Februar unter 30 %"
            res["unter30_winter_anzahl"] = u30
            res["winter_gesamt"] = n
            res["winter_hinweis"] = "Importe werden als gleichbleibend angenommen; der Markt reagiert in Wirklichkeit."
    except Exception as e:  # noqa: BLE001
        print("FEHL leer_winter", e, file=sys.stderr)
    try:
        res["kaelte_wahrscheinlichkeit"] = kaelte_ensemble(res)
    except Exception as e:  # noqa: BLE001
        alt = res.get("kaelte_wahrscheinlichkeit") or {}
        alt["fehler"] = f"{type(e).__name__}: {e}"[:300]
        res["kaelte_wahrscheinlichkeit"] = alt
        print("FEHL kaelte_ensemble", e, file=sys.stderr)
    return res


def gas_vorausschau():
    key = os.environ.get("GIE_API_KEY", "").strip()
    if not key:
        return {"stand": stamp(), "hinweis": "Noch kein GIE-Schlüssel hinterlegt."}
    old = read("gas_vorausschau.json", {})
    try:
        alt = datetime.strptime(old["stand"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        if os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch" and NOW - alt < timedelta(hours=5) and old.get("szenarien") and old.get("einspeicherung") and old.get("importausfall") and "abweichung_letzte_tage_gwh" in (old.get("verstromung") or {}) and old.get("modell_version") == 11 and read("gas_preisanalyse.json", {}).get("jahre") and read("gas_umfeld_vorausschau.json", {}).get("anlagen") and not old.get("fehler"):
            return vorausschau_zusatz(old)  # aufwendig (Historie seit 2018), deshalb nur alle paar Stunden; nur die Zusatzfelder werden aufgefrischt
    except (KeyError, ValueError):
        pass
    import modell
    hist = agsi_de_historie(key)
    # Tageshistorie dauerhaft festhalten (für Rückrechnungen ohne Schlüssel); Fehler hier dürfen die Vorausschau nicht stoppen
    try:
        if len(hist) > 1000:
            write_tage("agsi_historie.json", {"stand": stamp(), "quelle": "GIE AGSI+ (agsi.gie.eu), Deutschland gesamt",
                                              "spalten": ["full_prozent", "injection_gwh", "withdrawal_gwh", "gasInStorage_twh", "workingGasVolume_twh"]},
                       {t: [round(r["full"], 2), round(r["i"], 1), round(r["w"], 1), round(r["twh"], 3), round(r["kap"], 3)] for t, r in hist.items()})
    except Exception as e:  # noqa: BLE001
        print("FEHL agsi_historie", e, file=sys.stderr)
    temp = temp_historie()
    pipe, lng = read("gas_pipeline.json", {}), read("gas_lng.json", {})
    ausl = read("auslandseinfluss.json", {})
    cfg = read_cfg("modell.json")
    strom_daten = {"eta": cfg.get("wirkungsgrad_gaskraftwerke", 0.5)}
    try:
        strom_daten["gas_mwh"] = smard_erdgas_tage()
        wtage, _var = wind_historie()
        strom_daten["wind"] = wtage
        for schluessel, fn in (("kohle", smard_kohle_tage), ("preis", lambda: smard_reihe(4169, "DE-LU", "strompreis_historie.json", True)), ("ttf", ttf_historie)):
            try:
                strom_daten[schluessel] = fn()
            except Exception as e2:  # noqa: BLE001
                strom_daten[schluessel + "_fehler"] = f"{type(e2).__name__}: {e2}"[:120]
    except Exception as e:  # noqa: BLE001
        strom_daten["fehler"] = f"{type(e).__name__}: {e}"[:200]
    try:
        extrem_daten = temp_extremwinter()
    except Exception:  # noqa: BLE001
        extrem_daten = None
    bn = read("bnetza_gas.json", {})
    bn_ok = bool(bn.get("tag")) and (NOW.date() - datetime.strptime(bn["tag"], "%Y-%m-%d").date()).days <= 4 and bool(bn.get("netto_pipeline"))
    if bn_ok:  # Plausibilität: mindestens 60 % des Medians der Vortage (verlauf_netto), sonst unvollständiger Randtag
        try:
            vor = sorted([v for t_, v in bn.get("verlauf_netto", []) if t_ < bn["tag"] and v][-7:])
            if vor and (bn.get("netto_gesamt") or 0) < 0.6 * vor[len(vor) // 2]:
                bn_ok = False
        except Exception:  # noqa: BLE001
            pass
    vw, vmax = None, None
    try:
        mx_ = (bn.get("verbrauch", {}).get("gesamt_w", {}) or {}).get("max_1821") or []
        vmax = max([x for x in mx_ if x], default=None)
    except Exception:  # noqa: BLE001
        vmax = None
    try:
        g25 = (bn.get("verbrauch", {}).get("gesamt_w", {}) or {}).get("2025") or []
        zeit = [x for x in g25[45:52] + g25[0:13] if x]
        if len(zeit) >= 18:
            vw = round(sum(zeit) / len(zeit))
    except Exception:  # noqa: BLE001
        vw = None
    res, ctx = modell.vorausschau(hist, temp, read("wetter.json", {}), cfg, max(hist),
                                  {"pipeline_netto": bn["netto_pipeline"] if bn_ok else pipe.get("summe_netto"), "lng": (bn.get("import_lng") if bn_ok else None) or lng.get("summe"),
                                   "quelle_import": "Bundesnetzagentur" if bn_ok else "ENTSOG", "verbrauch_winter_gwh": vw, "zufuhr_netto_gesamt": (bn.get("netto_gesamt") if bn_ok else None), "verbrauch_spitze_woche_gwh": vmax,
                                   "norwegen": (bn.get("import_land", {}).get("Norwegen") if bn_ok else None) or next((g["netto"] for g in pipe.get("gruppen", []) if g.get("name") == "Norwegen"), None),
                                   "kaelte_ausland_gwh": (-ausl["effekt_kaltwelle_gwh"] if ausl.get("effekt_kaltwelle_gwh") and ausl["effekt_kaltwelle_gwh"] < 0 else None),
                                   "kaelte_ausland_beleg": bool(ausl.get("belegt"))}, strom_daten, extrem_daten)
    res["stand"] = stamp()
    res["modell_version"] = 11
    # Ehrliche Rückrechnung (ohne den jeweiligen Testwinter angepasst) für die 14-tägige Modellprüfung
    try:
        if strom_daten.get("gas_mwh") and strom_daten.get("wind"):
            res["rueckrechnung_lowo"] = {"netto": modell.rueckrechnung_lowo(hist, temp, strom_daten, ctx["basis"], True),
                                         "alt": modell.rueckrechnung_lowo(hist, temp, strom_daten, ctx["basis"], False),
                                         "hinweis": "Je Winter ohne diesen Winter angepasst. Stichtage 1.11., 1.12., 1.1., 1.2.; Schlüssel = Tage Horizont bzw. 1. April."}
    except Exception as e:  # noqa: BLE001
        res["rueckrechnung_lowo"] = {"fehler": f"{type(e).__name__}: {e}"[:200]}
    # Verlauf der Prognose festhalten, damit sichtbar wird, wie sie sich mit dem tatsächlichen Verlauf ändert
    try:
        pv = read("prognose_verlauf.json", {"eintraege": []}).get("eintraege", [])
        tag = max(hist)
        sz = res["szenarien"]
        eintrag = {"tag": tag, "fuellstand": res["ausgangslage"]["fuellstand_prozent"], "mild_feb": sz["mild"]["konstant"]["fuellstand_ziel_tag"],
                   "normal_feb": sz["normal"]["konstant"]["fuellstand_ziel_tag"], "kalt_feb": sz["kalt"]["konstant"]["fuellstand_ziel_tag"],
                   "normal_ende": sz["normal"]["konstant"]["fuellstand_ende"], "normal_unter30": sz["normal"]["konstant"]["erreicht"].get(30), "normal_unter20": sz["normal"]["konstant"]["erreicht"].get(20),
                   "pfad14": sz["normal"]["konstant"]["verlauf"][:8], "stand": stamp(), "version": res["modell_version"]}
        try:  # Vorhersage und Band nach 3/7/14/30 Tagen für die Prüfschleife
            import pruefschleife
            pfad_n = sz["normal"]["konstant"]["verlauf"]
            band_h = (res.get("band") or {}).get("horizonte") or {}
            eintrag["h"] = {}
            for h_ in pruefschleife.HORIZONTE:
                p_ = pruefschleife.im_pfad(pfad_n, (datetime.strptime(tag, "%Y-%m-%d").date() + timedelta(days=h_)).isoformat())
                if p_ is not None:
                    eintrag["h"][str(h_)] = dict({"p": round(p_, 2)}, **{k_: v_ for k_, v_ in band_h.get(str(h_), {}).items() if k_ != "p50"})
        except Exception as e3:  # noqa: BLE001
            print("FEHL prognose_horizonte", e3, file=sys.stderr)
        pv = [e for e in pv if e.get("tag") != tag] + [eintrag]
        write("prognose_verlauf.json", {"eintraege": sorted(pv, key=lambda e: e["tag"])[-120:]})
        # Gegenprobe: frühere Vorhersagen gegen den tatsächlichen Verlauf
        fehler_h = {"bis3": [], "bis7": [], "bis14": []}
        for e_ in pv:
            for dt_, pct in e_.get("pfad14", []):
                if dt_ in hist and dt_ > e_["tag"]:
                    hz = (datetime.strptime(dt_, "%Y-%m-%d").date() - datetime.strptime(e_["tag"], "%Y-%m-%d").date()).days
                    err_ = pct - hist[dt_]["full"]
                    fehler_h["bis3" if hz <= 3 else "bis7" if hz <= 7 else "bis14"].append(abs(err_))
        res["gegenprobe"] = {k_: (round(sum(v_) / len(v_), 1) if v_ else None) for k_, v_ in fehler_h.items()}
        res["gegenprobe"]["anzahl"] = sum(len(v_) for v_ in fehler_h.values())
    except Exception as e:  # noqa: BLE001
        print("FEHL prognose_verlauf", e, file=sys.stderr)
    # Gaspreis (TTF) und Einspeicherung seit 2018
    try:
        write("gas_preisanalyse.json", preisanalyse(hist))
    except Exception as e:  # noqa: BLE001
        write("gas_preisanalyse.json", {"stand": stamp(), "fehler": f"{type(e).__name__}: {e}"[:300]})
    # Speicher im Umfeld Brandenburgs: je Anlage eigene Historie und eigene Vorausschau
    try:
        fac = []
        for a in read_cfg("brandenburg-speicher.json").get("umfeld", []):
            h = agsi_de_historie(key, 2018, f"&company={firma_von(a['eic'])}&facility={a['eic']}")
            if h:
                fac.append({"name": a["name"], "region": a.get("region", ""), "hist": h})
        ev = modell.umfeld_vorausschau(fac, hist, ctx["fit"], temp, ctx["tmaps"], ctx["start"], ctx["bis"], cfg["ziel"]["datum"], ctx["basis"])
        ev["stand"] = stamp()
        ev["quelle"] = "GIE AGSI+ (je Anlage seit 2018), Open-Meteo, eigene Berechnung"
        ev["ziel"] = cfg["ziel"]
        write("gas_umfeld_vorausschau.json", ev)
    except Exception as e:  # noqa: BLE001
        write("gas_umfeld_vorausschau.json", {"stand": stamp(), "fehler": f"{type(e).__name__}: {e}"[:500]})
        print("FEHL umfeld_vorausschau", e, file=sys.stderr)
    res["quelle"] = "GIE AGSI+ (Speicherdaten seit 2018), Open-Meteo (Temperaturen), eigene Berechnung"
    return vorausschau_zusatz(res)


# ---------- Reichweite der Gasspeicher (Schätzung) ----------
def hdd(t):
    return max(0.0, 15.0 - t) if t is not None else None  # Heizgradtage, Basis 15 °C


def projektion(stock, kap, w7, i7, temps, idx):
    """Füllstand der nächsten Tage: Ausspeicherung folgt dem Heizbedarf, Einspeicherung bleibt wie in den letzten 7 Tagen."""
    ref = [hdd(t) for t in temps[max(0, idx - 7):idx] if t is not None]
    ref = sum(ref) / len(ref) if ref else None
    pro = []
    ist = stock
    for k, t in enumerate(temps[idx:]):
        h = hdd(t)
        faktor = (h / ref) if (ref and ref > 0.5 and h is not None) else 1.0
        netto = w7 * faktor - i7
        ist = min(kap, max(0.0, ist - netto / 1000.0))  # GWh -> TWh
        pro.append(round(ist / kap * 100, 1) if kap else None)
    return pro


def reichweite_fuer(name, fluss, stock, kap, temps, tage, idx, ziel=None):
    if not fluss or not kap:
        return None
    letzte = fluss[-7:]
    w7 = sum(f[2] for f in letzte) / len(letzte)
    i7 = sum(f[1] for f in letzte) / len(letzte)
    netto7 = w7 - i7
    out = {"name": name, "inhalt_twh": round(stock, 3), "kapazitaet_twh": round(kap, 3), "fuellstand_prozent": round(stock / kap * 100, 1),
           "ausspeicherung_7t_gwh": round(w7, 1), "einspeicherung_7t_gwh": round(i7, 1), "netto_7t_gwh": round(netto7, 1)}
    out["tage_aktuell"] = round(stock * 1000 / netto7) if netto7 > 0.01 else None
    pro = projektion(stock, kap, w7, i7, temps, idx) if temps and temps[idx:] else []
    out["projektion"] = [[tage[idx + k], v] for k, v in enumerate(pro)]
    # Tage bis leer mit Wetter: Vorhersagezeitraum, danach Mittel der Vorhersage fortschreiben
    leer = None
    if pro:
        if any(v is not None and v <= 0.05 for v in pro):
            leer = next(k for k, v in enumerate(pro) if v is not None and v <= 0.05) + 1
        else:
            fall = (pro[-2] - pro[-1]) if len(pro) > 1 and pro[-2] is not None and pro[-1] is not None else 0
            if fall > 0.01:
                leer = len(pro) + round(pro[-1] / fall)
    out["tage_wetter"] = leer
    if ziel:
        rest = stock - ziel["prozent"] / 100 * kap
        heute = NOW.date()
        stichtag = datetime.strptime(ziel["datum"], "%Y-%m-%d").date()
        out["ziel"] = {"prozent": ziel["prozent"], "datum": ziel["datum"], "tage_bis_stichtag": (stichtag - heute).days}
        if rest <= 0:
            out["ziel"]["tage_bis_marke"] = 0
        elif netto7 > 0.01:
            tage_m = round(rest * 1000 / netto7)
            out["ziel"]["tage_bis_marke"] = tage_m
            out["ziel"]["marke_ca_datum"] = (heute + timedelta(days=tage_m)).isoformat()
    return out


def reichweite():
    sp, we = read("gas_speicher.json", {}), read("wetter.json", {})
    if not sp.get("deutschland"):
        return {"stand": stamp(), "hinweis": "Keine Speicherdaten."}
    tage, idx = we.get("tage", []), we.get("heute_index", 7)
    de = sp["deutschland"]
    out = {"stand": stamp(), "annahmen": ("Reine Schätzung nur für die Gasspeicher, ohne Importe, LNG und Verbrauchsänderungen. Grundlage: mittlere Ein- und Ausspeicherung der letzten 7 Tage. "
                                           "Mit Wetter: Die Ausspeicherung folgt dem Heizbedarf (Heizgradtage, Basis 15 °C) der Temperaturvorhersage."),
           "deutschland": reichweite_fuer("Deutschland", de.get("fluss"), de["gas_twh"], de["kapazitaet_twh"], we.get("deutschland"), tage, idx,
                                         {"prozent": 30, "datum": "2027-02-01"}),
           "ziel_quelle": "Bundesnetzagentur, Seite „Aktuelle Lage der Gasversorgung“ (Füllstandsvorgabe 30 % zum 1. Februar 2027)",
           "brandenburg": [r for r in (reichweite_fuer(b["name"], b.get("fluss"), b["gas_twh"], b["kapazitaet_twh"], we.get("brandenburg"), tage, idx)
                                       for b in sp.get("brandenburg", [])) if r]}
    return out


# ---------- Bundesnetzagentur: Gasbilanz und Verbrauch (amtliche Tageswerte, in die Seite eingebettet) ----------
BNETZA_URL = "https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/Versorgungssicherheit/aktuelle_gasversorgung/_svg/Gasverbrauch_Gesamt_woechentlich/Gasverbrauch_Gesamt_W_2023.html"
BNETZA_ABSCHNITTE = {
    "importe": "Gasimporte in GWh/Tag", "exporte": "Gasexporte in GWh/Tag", "foerderung": "Gasförderung in Deutschland in GWh/Tag",
    "industrie_w": "Gasverbrauch Industriekunden, wöchentlicher Mittelwert", "haushalt_w": "Gasverbrauch Haushalts- und Gewerbekunden, wöchentlicher Mittelwert",
    "gesamt_w": "Gasverbrauch in Deutschland, wöchentlicher Mittelwert", "temp_w": "Temperatur in °C, wöchentlicher Mittelwert",
}


def bnetza_gas():
    import re
    t = http(BNETZA_URL, timeout=90)
    pos = {}
    for k, ueb in BNETZA_ABSCHNITTE.items():
        m = re.search(r"<h[2-5][^>]*>\s*" + re.escape(ueb) + r"\s*</h[2-5]>", t)
        if not m:
            raise ValueError("Abschnitt nicht gefunden: " + ueb)
        pos[k] = m.start()
    ende = len(t)
    grenzen = sorted(pos.values()) + [ende]

    def abschnitt(k):
        a = pos[k]
        b = next(x for x in grenzen if x > a)
        seg = t[a:b]
        m1 = re.search(r"labels:\s*\[", seg)
        if m1:  # nur das erste Diagramm des Abschnitts, nicht spätere Varianten (Wochenwerte)
            m2 = re.search(r"labels:\s*\[", seg[m1.end():])
            seg = seg[:m1.end() + m2.start()] if m2 else seg
        lab = re.search(r"labels:\s*\[([^\]]*)\]", seg)
        xs = re.findall(r"'([^']*)'", lab.group(1)) if lab else []
        reihen = {}
        for l, d in re.findall(r"label:\s*'([^']*)',\s*data:\s*\[([^\]]*)\]", seg):
            w = []
            for x in d.split(","):
                x = x.strip()
                try:
                    w.append(float(x))
                except ValueError:
                    w.append(None)
            reihen.setdefault(l, w)
        return xs, reihen

    out = {"stand": stamp(), "quelle": "Bundesnetzagentur, Aktuelle Lage Gasversorgung (Tageswerte aus den Grafiken)", "einheit": "GWh/Tag"}
    xs, imp = abschnitt("importe")
    if not xs or "Deutschland Import" not in imp:
        raise ValueError("Importdaten unvollständig")
    xe, exp = abschnitt("exporte")
    xf, foe = abschnitt("foerderung")
    if "Produktion" not in foe or not exp:
        raise ValueError("Export- oder Förderdaten unvollständig")
    if "Deutschland Exporte" not in exp:
        exp["Deutschland Exporte"] = [round(sum(exp[k][i] or 0 for k in exp), 1) for i in range(len(xe))]

    def letzte(w, n=1):
        return [x for x in w if x is not None][-n:]

    def tag_von(x):
        return x[6:10] + "-" + x[3:5] + "-" + x[0:2]
    # Der letzte Tag, für den alle drei Reihen Werte haben
    # Randtag prüfen: unvollständiger letzter Tag (< 60 % des Medians der 7 Vortage) wird verworfen, dann gilt der Vortag
    imp_g = imp["Deutschland Import"]
    i_i = len(xs) - 1
    verworfen = []
    while i_i > 8:
        vor = sorted(x for x in imp_g[max(0, i_i - 7):i_i] if x is not None)
        med = vor[len(vor) // 2] if vor else None
        if imp_g[i_i] is None or (med and imp_g[i_i] < 0.6 * med):
            verworfen.append(tag_von(xs[i_i]))
            i_i -= 1
        else:
            break
    tag = tag_von(xs[i_i])
    i_e = xe.index(xs[i_i]) if xs[i_i] in xe else None
    i_f = xf.index(xs[i_i]) if xs[i_i] in xf else None
    if i_e is None or i_f is None:
        raise ValueError("Tage der Reihen passen nicht zusammen")
    tag_werte = {k: imp[k][i_i] for k in imp}
    out["tag"] = tag
    if verworfen:
        out["verworfene_randtage"] = verworfen
    out["import_land"] = {k: v for k, v in tag_werte.items() if k not in ("Deutschland Import", "LNG")}
    out["import_lng"] = tag_werte.get("LNG")
    out["import_gesamt"] = tag_werte["Deutschland Import"]
    out["export_land"] = {k: v[i_e] for k, v in exp.items() if k != "Deutschland Exporte"}
    out["export_gesamt"] = exp["Deutschland Exporte"][i_e]
    out["foerderung"] = foe["Produktion"][i_f]
    out["summe_pruefung"] = round(sum(v for k, v in tag_werte.items() if k not in ("Deutschland Import",) and v is not None) - tag_werte["Deutschland Import"], 1)
    out["netto_pipeline"] = round(out["import_gesamt"] - (out["import_lng"] or 0) - out["export_gesamt"], 1)
    out["netto_gesamt"] = round(out["import_gesamt"] - out["export_gesamt"] + out["foerderung"], 1)
    verlauf = []
    for k in range(max(0, i_i - 13), i_i + 1):
        d = xs[k]
        if d in xe and d in xf and imp["Deutschland Import"][k] is not None and exp["Deutschland Exporte"][xe.index(d)] is not None:
            verlauf.append([tag_von(d), round(imp["Deutschland Import"][k] - exp["Deutschland Exporte"][xe.index(d)] + (foe["Produktion"][xf.index(d)] or 0))])
    out["verlauf_netto"] = verlauf
    merke_nettoimport("bnetza", {t: v for t, v in verlauf}, "Bundesnetzagentur: Import minus Export plus Förderung (Tageswerte aus den Grafiken)")
    # Verbrauch (Wochenmittel in GWh/Tag): laufendes Jahr gegen 2025, 2024 und Mittel/Minimum/Maximum 2018 bis 2021
    ver = {}
    for k in ("gesamt_w", "industrie_w", "haushalt_w", "temp_w"):
        xw, rw = abschnitt(k)
        jahr = str(NOW.year)
        if jahr not in rw:
            raise ValueError("Verbrauch " + k + ": Reihe " + jahr + " fehlt")
        akt = rw[jahr]
        n = max((i for i, x in enumerate(akt) if x is not None), default=-1)
        ver[k] = {"woche": n + 1, "jahr": [x for x in akt[:n + 1]]}
        for l, w in rw.items():
            kl = l.lower()
            if l in ("2025", "2024"):
                ver[k][l] = w
            elif "durchschnitt" in kl and "2018" in kl and "mittel" not in ver[k]:
                ver[k]["mittel_1821"] = w
            elif kl.startswith("minimum"):
                ver[k]["min_1821"] = w
            elif kl.startswith("maximum"):
                ver[k]["max_1821"] = w
    out["verbrauch"] = ver
    return out


def strom_plus():
    import lage_plus
    f = read("frequenz.json", {})
    return lage_plus.lauf(get_json, ec_hole, f)


def stromausfall():
    import stromausfall as sa
    return sa.lauf(read("stromausfall.json", {}))


def main():
    nur = set(sys.argv[1:])
    jobs = [
        ("frequenz.json", frequenz), ("netzfrequenz.json", netzfrequenz), ("netz_umfeld.json", netz_umfeld), ("strom.json", strom), ("gas_pipeline.json", gas_pipeline),
        ("gas_lng.json", gas_lng), ("gas_speicher.json", gas_speicher), ("kraftstoff.json", kraftstoff), ("rohoel.json", rohoel),
        ("wetter.json", wetter), ("gas_historie.json", gas_historie), ("reichweite.json", reichweite),
        ("gas_europa.json", gas_europa), ("gas_anlagen.json", gas_anlagen),
        ("gaspreis.json", gaspreis), ("lng_tanks.json", lng_tanks), ("gas_umfeld.json", gas_umfeld), ("gas_stoerungen.json", gas_stoerungen), ("faktoren_extra.json", faktoren_extra), ("auslandseinfluss.json", auslandseinfluss), ("verbraucherpreise.json", verbraucherpreise), ("bnetza_gas.json", bnetza_gas), ("gas_vorausschau.json", gas_vorausschau),
        ("strom_prognose.json", strom_prognose), ("strom_50hertz.json", strom_50hertz), ("weltraumwetter.json", weltraumwetter), ("frankreich.json", frankreich), ("strom_plus.json", strom_plus),
        # stromausfall.json: eigener Lauf alle 15 min (.github/workflows/ausfall.yml)
    ]
    for name, fn in jobs:
        if nur and name.split(".")[0] not in nur:
            continue
        keep_on_error(name, fn)
    if not nur or "pruefschleife" in nur:
        try:
            import pruefschleife
            pruefschleife.lauf(DATA, immer="pruefschleife" in nur)
        except Exception as e:  # noqa: BLE001
            print("FEHL pruefschleife", e, file=sys.stderr)
    meta = read("meta.json", {})
    meta["letzter_lauf"] = stamp()
    # B1: Status je Datei: ok, seit wann Fehler, fachliches Datum der Daten (nur Quellen dieses Laufs werden aufgefrischt)
    q = meta.get("quellen", {}) if isinstance(meta.get("quellen"), dict) else {}
    for n_, st in QUELLEN_STATUS.items():
        alt = q.get(n_, {})
        q[n_] = {"ok": st["ok"], "letzter_versuch": stamp(), "fehler": None if st["ok"] else st["fehler"],
                 "fehler_seit": None if st["ok"] else (alt.get("fehler_seit") or stamp()),
                 "letzter_erfolg": stamp() if st["ok"] else alt.get("letzter_erfolg"), "fach_datum": st["fach_datum"]}
    meta["quellen"] = q
    meta["quellen_fehler"] = sorted(n_ for n_, v in q.items() if not v.get("ok"))
    write("meta.json", meta)


if __name__ == "__main__":
    main()
