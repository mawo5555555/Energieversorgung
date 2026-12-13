#!/usr/bin/env python3
"""Stromausfälle in Europa: sammelt offene Live-Quellen in data/stromausfall.json.

Drei Ebenen, alle einzeln abgesichert (fällt eine Quelle aus, steht sie mit Fehler in "quellen"):
  1. Netzbetreiber-Meldungen mit Ort (genaue Punkte auf der Karte)
  2. Amtliche Warnungen (NINA/BBK) mit Stichwort Strom
  3. Lagebild je Land: Nachrichten der letzten 24 h (Google News RSS je Landessprache),
     GDACS-Katastrophen in Europa, IODA-Internetausfälle (Indikator für großflächige Ausfälle)
Nur Standardbibliothek. Aufruf: python scripts/fetch_data.py stromausfall
"""
import csv
import io
import json
import os
import re
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta, timezone

UA = "Mozilla/5.0 (energie-dashboard; privat)"
NOW = datetime.now(timezone.utc)
MAX_PUNKTE = 1500

# Land: Name, Mittelpunkt (lat, lon), Suchbegriffe (Google News), hl, gl
LAENDER = {
    "DE": ("Deutschland", 51.1, 10.4, ['Stromausfall'], "de", "DE"),
    "AT": ("Österreich", 47.6, 14.1, ['Stromausfall'], "de", "AT"),
    "CH": ("Schweiz", 46.8, 8.2, ['Stromausfall'], "de", "CH"),
    "FR": ("Frankreich", 46.6, 2.4, ['"coupure de courant"', '"panne d\'électricité"'], "fr", "FR"),
    "BE": ("Belgien", 50.6, 4.6, ['stroomstoring', '"panne de courant"'], "nl", "BE"),
    "NL": ("Niederlande", 52.2, 5.5, ['stroomstoring'], "nl", "NL"),
    "LU": ("Luxemburg", 49.8, 6.1, ['"coupure de courant" Luxembourg', 'Stromausfall Luxemburg'], "fr", "LU"),
    "GB": ("Vereinigtes Königreich", 53.5, -1.8, ['"power cut"'], "en", "GB"),
    "IE": ("Irland", 53.2, -8.0, ['"power outage" Ireland', '"without power" ESB'], "en", "IE"),
    "ES": ("Spanien", 40.2, -3.6, ['apagón', '"corte de luz"'], "es", "ES"),
    "PT": ("Portugal", 39.6, -8.0, ['apagão', '"falha de energia"'], "pt-PT", "PT"),
    "IT": ("Italien", 42.8, 12.6, ['blackout elettrico', '"senza corrente"'], "it", "IT"),
    "DK": ("Dänemark", 56.0, 9.6, ['strømafbrydelse', 'strømsvigt'], "da", "DK"),
    "NO": ("Norwegen", 61.5, 9.0, ['strømbrudd'], "no", "NO"),
    "SE": ("Schweden", 62.5, 16.0, ['strömavbrott'], "sv", "SE"),
    "FI": ("Finnland", 63.5, 26.0, ['sähkökatko'], "fi", "FI"),
    "EE": ("Estland", 58.7, 25.5, ['elektrikatkestus'], "et", "EE"),
    "LV": ("Lettland", 56.9, 24.8, ['elektrības traucējumi'], "lv", "LV"),
    "LT": ("Litauen", 55.3, 23.9, ['elektros sutrikimai'], "lt", "LT"),
    "PL": ("Polen", 52.1, 19.4, ['"awaria prądu"', '"brak prądu"'], "pl", "PL"),
    "CZ": ("Tschechien", 49.8, 15.5, ['"výpadek proudu"'], "cs", "CZ"),
    "SK": ("Slowakei", 48.7, 19.6, ['"výpadok elektriny"', '"bez elektriny"'], "sk", "SK"),
    "HU": ("Ungarn", 47.2, 19.4, ['áramszünet'], "hu", "HU"),
    "SI": ("Slowenien", 46.1, 14.9, ['"izpad elektrike"', '"brez elektrike"'], "sl", "SI"),
    "HR": ("Kroatien", 45.3, 16.0, ['"nestanak struje"'], "hr", "HR"),
    "BA": ("Bosnien-Herzegowina", 44.2, 17.8, ['"nestanak struje"'], "bs", "BA"),
    "RS": ("Serbien", 44.0, 20.8, ['"nestanak struje"', '"bez struje"'], "sr", "RS"),
    "ME": ("Montenegro", 42.8, 19.3, ['"nestanak struje"'], "sr", "ME"),
    "AL": ("Albanien", 41.1, 20.1, ['"ndërprerje e energjisë"'], "sq", "AL"),
    "MK": ("Nordmazedonien", 41.6, 21.7, ['"без струја"'], "mk", "MK"),
    "GR": ("Griechenland", 39.3, 22.0, ['"διακοπή ρεύματος"', 'μπλακ άουτ'], "el", "GR"),
    "BG": ("Bulgarien", 42.7, 25.3, ['"спиране на тока"', '"без ток"'], "bg", "BG"),
    "RO": ("Rumänien", 45.9, 24.9, ['"pană de curent"', '"fără curent"'], "ro", "RO"),
    "MD": ("Moldau", 47.2, 28.5, ['"fără lumină"', '"pană de curent"'], "ro", "MD"),
    "UA": ("Ukraine", 49.0, 31.4, ['відключення світла', 'блекаут'], "uk", "UA"),
    "CY": ("Zypern", 35.0, 33.2, ['"διακοπή ρεύματος" Κύπρος'], "el", "CY"),
    "MT": ("Malta", 35.9, 14.4, ['"power cut" Malta'], "en", "MT"),
    "IS": ("Island", 64.9, -18.6, ['rafmagnsleysi'], "is", "IS"),
    "TR": ("Türkei", 39.0, 35.2, ['"elektrik kesintisi"'], "tr", "TR"),
}
EUROPA_BBOX = (-25.0, 34.0, 45.0, 72.0)  # lon_min, lat_min, lon_max, lat_max


START = time.time()
BUDGET_S = int(os.environ.get("AUSFALL_BUDGET_S", "420"))   # danach wird geschrieben, was da ist
MAX_TIMEOUT = int(os.environ.get("AUSFALL_MAX_TIMEOUT", "20"))


def http(url, headers=None, timeout=40, data=None):
    timeout = min(timeout, MAX_TIMEOUT)
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


def get_json(url, **kw):
    return json.loads(http(url, **kw))


def zahl(x):
    try:
        v = float(x)
        return int(v) if v == int(v) else v
    except (TypeError, ValueError):
        return None


def iso(s):
    """Beliebige Zeitangabe → ISO UTC (oder None)."""
    if not s:
        return None
    s = str(s).strip()
    for fmt in (None, "%d/%m/%Y %H:%M", "%Y-%m-%d %H:%M:%S"):
        try:
            d = datetime.fromisoformat(s.replace("Z", "+00:00")) if fmt is None else datetime.strptime(s, fmt)
            if d.tzinfo is None:
                d = d.replace(tzinfo=timezone.utc)  # UK-Zeiten im Winter = UTC
            return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
        except ValueError:
            continue
    return None


def in_europa(lat, lon):
    return lat is not None and lon is not None and EUROPA_BBOX[1] <= lat <= EUROPA_BBOX[3] and EUROPA_BBOX[0] <= lon <= EUROPA_BBOX[2]


def punkt(q, land, lat, lon, kunden=None, start=None, geplant=False, ort=None, text=None, ende=None, ref=None):
    lat, lon = zahl(lat), zahl(lon)
    if not in_europa(lat, lon):
        return None
    if isinstance(ort, (list, tuple)):
        ort = ";".join(str(x) for x in ort)
    if ort:
        teile = [re.sub(r"\s+", " ", x).strip() for x in re.split(r"[;,]", str(ort)) if x.strip()]
        ort = (teile[0] + (f" +{len(teile) - 1}" if len(teile) > 1 else "")) if teile else None
    return {k: v for k, v in {"q": q, "l": land, "la": round(lat, 4), "lo": round(lon, 4), "k": kunden, "s": start, "e": ende,
                              "g": 1 if geplant else 0, "o": ort, "t": (text or "")[:160] or None, "r": ref}.items() if v not in (None, "")}


# ---------------- Geokodierung UK-Postleitzahlen (postcodes.io, offen, OGL) ----------------
_OUTCODES = {}


def uk_outcode(pc):
    oc = (pc or "").strip().upper().split(" ")[0]
    oc = re.sub(r"[^A-Z0-9]", "", oc)
    if len(oc) > 4 and " " not in (pc or ""):
        oc = oc[:-3]
    if not oc:
        return None
    if oc not in _OUTCODES:
        try:
            r = get_json("https://api.postcodes.io/outcodes/" + urllib.parse.quote(oc), timeout=15).get("result") or {}
            _OUTCODES[oc] = (r.get("latitude"), r.get("longitude"))
        except Exception:  # noqa: BLE001
            _OUTCODES[oc] = (None, None)
    return _OUTCODES[oc]


def ods_alle(basis, dataset, limit=100, maxn=1000):
    """Opendatasoft Explore API v2.1: alle Datensätze seitenweise."""
    out, off = [], 0
    while off < maxn:
        d = get_json(f"{basis}/api/explore/v2.1/catalog/datasets/{dataset}/records?limit={limit}&offset={off}")
        rs = d.get("results", [])
        out += rs
        off += limit
        if len(rs) < limit or off >= (d.get("total_count") or 0):
            break
    return out


# ================= Ebene 0: Messwerte (Last und Frequenz) =================
# Ein großflächiger Ausfall zeigt sich sofort im Stromverbrauch des Landes (Last bricht ein)
# und in der Netzfrequenz des Synchrongebiets. Das ist unabhängig von Meldungen.
EC_LAENDER = ["de", "at", "fr", "be", "nl", "ie", "es", "pt", "it", "dk", "se", "fi", "ee", "lv", "lt", "pl", "cz", "sk", "hu", "si", "hr",
              "ba", "rs", "me", "mk", "gr", "bg", "ro", "ch", "no", "al"]


def _vergleich(werte, tick_s, weglassen=0, fenster=1):
    """werte: Liste (ts, MW). Mittel der letzten `fenster` Werte gegen dieselben Uhrzeiten vor 7 Tagen
    (gleicher Wochentag), sonst Median der Vortage. `weglassen`: jüngste Werte überspringen (oft noch unvollständig)."""
    werte = [(t, v) for t, v in werte if v is not None and v > 0]
    if weglassen:
        werte = werte[:-weglassen]
    if len(werte) < 10:
        return None
    frueher = dict(werte)
    jetzt, basis = [], []
    for t, v in werte[-fenster:]:
        w7 = frueher.get(t - 7 * 86400)
        alt = [frueher.get(t - tg * 86400) for tg in range(1, 8)]
        alt = [x for x in alt if x]
        b = w7 or (median(alt) if alt else None)
        if b:
            jetzt.append(v)
            basis.append(b)
    if not jetzt:
        return None
    v0, m = sum(jetzt) / len(jetzt), sum(basis) / len(basis)
    out = {"mw": round(v0), "ueblich": round(m), "abw": round((v0 / m - 1) * 100, 1), "zeit": datetime.fromtimestamp(werte[-1][0], timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "alter_min": round((NOW.timestamp() - werte[-1][0]) / 60)}
    # Großer Einbruch ist ein Kandidat (braucht zweite Quelle), kein Datenfehler. Unsicher nur bei unplausiblem Anstieg.
    vor = [v for _, v in werte[-4:-1]]
    if vor and v0 < 0.74 * (sum(vor) / len(vor)):
        out["einbruch"] = 1
    if out["abw"] > 60:
        out["unsicher"] = 1
    # Tagestrend: Abweichung zur Vorwoche in den 3 bis 24 Stunden davor (Wetter, Feiertag).
    # Ein Ausfall ist ein plötzlicher Einbruch gegenüber diesem Trend.
    t_end = werte[-1][0]
    trend = []
    for t, v in werte:
        if t_end - 24 * 3600 <= t <= t_end - 3 * 3600:
            b0 = frueher.get(t - 7 * 86400)
            if b0:
                trend.append((v / b0 - 1) * 100)
    if len(trend) >= 4:
        out["trend"] = round(median(trend), 1)
        out["sprung"] = round(out["abw"] - out["trend"], 1)
        mt = sum(trend) / len(trend)
        out["rauschen"] = round((sum((x - mt) ** 2 for x in trend) / len(trend)) ** 0.5, 1)
    return out


ERZ_TYPEN = {"kohle": ("Fossil brown coal / lignite", "Fossil hard coal"), "gas": ("Fossil gas",), "saldo": ("Cross border electricity trading",)}


def _erzeugung(d):
    """Kohle, Gas und Import-Saldo (positiv = Import) jetzt gegen den Median derselben Uhrzeit der letzten 7 Tage (MW)."""
    ts = d.get("unix_seconds") or []
    reihen = {p.get("name"): p.get("data") or [] for p in d.get("production_types", [])}
    out, zeit = {}, None
    for k, namen in ERZ_TYPEN.items():
        serien = [reihen[n] for n in namen if n in reihen and len(reihen[n]) == len(ts)]
        if not serien or not ts:
            continue
        werte = [None if any(x[i] is None for x in serien) else sum(x[i] for x in serien) for i in range(len(ts))]
        i = next((j for j in range(len(werte) - 2, -1, -1) if werte[j] is not None), None)   # letzten (oft unvollständigen) Wert weglassen
        if i is None:
            continue
        idx = {t: j for j, t in enumerate(ts)}
        frueher = [werte[idx[ts[i] - k2 * 86400]] for k2 in range(1, 8) if (ts[i] - k2 * 86400) in idx and werte[idx[ts[i] - k2 * 86400]] is not None]
        out[k] = round(werte[i])
        if len(frueher) >= 4:
            out[k + "_ueblich"] = round(median(frueher))
        if k == "kohle" or zeit is None:
            zeit = ts[i]
    if out and zeit:
        out["zeit"] = datetime.fromtimestamp(zeit, timezone.utc).strftime("%Y-%m-%dT%H:%MZ")
    return out


def q_last_ec(alt):
    """Energy-Charts (Fraunhofer ISE, Daten ENTSO-E): Last je Land, 8 Tage. Höchstens alle 2 h neu (Rücksicht auf die API)."""
    vorher = (alt.get("last") or {})
    st = vorher.get("_ec_stand")
    if st and os.environ.get("GITHUB_EVENT_NAME") != "workflow_dispatch" and NOW - datetime.fromisoformat(st.replace("Z", "+00:00")) < timedelta(minutes=110):
        return {k: v for k, v in vorher.items() if not k.startswith("_") and v.get("q") == "ec"}, st
    start = (NOW - timedelta(days=8)).strftime("%Y-%m-%dT00:00Z")
    ende = NOW.strftime("%Y-%m-%dT%H:00Z")
    out = {}
    for c in EC_LAENDER:
        if time.time() - START > BUDGET_S + 240:   # Teilergebnis statt Abbruch des ganzen Laufs
            break
        for versuch in range(2):
            try:
                d = get_json(f"https://api.energy-charts.info/public_power?country={c}&start={start}&end={ende}", timeout=40)
                ts = d.get("unix_seconds") or []
                load = next((p["data"] for p in d.get("production_types", []) if p.get("name") == "Load"), None)
                if load:
                    tick = (ts[1] - ts[0]) if len(ts) > 1 else 900
                    v = _vergleich(list(zip(ts, load)), tick, weglassen=1)
                    if v:
                        v["q"] = "ec"
                        try:
                            e = _erzeugung(d)
                        except Exception:  # noqa: BLE001
                            e = None
                        if e:
                            v["erz"] = e
                            # Gegenprobe: gemeldete Erzeugung (Kohle+Gas) plus Import weit über dem Verbrauch -> Lastwert unvollständig
                            versorgt = (e.get("kohle") or 0) + (e.get("gas") or 0) + max(0, e.get("saldo") or 0)
                            if v.get("mw") and versorgt > 1.3 * v["mw"]:
                                v["unsicher"] = 1
                                v["hinweis"] = "Verbrauchswert unvollständig (Erzeugung + Import höher)"
                        out[c.upper()] = v
                break
            except urllib.error.HTTPError as e:
                if e.code == 429 and versuch == 0:
                    time.sleep(20)
                    continue
                break
            except Exception:  # noqa: BLE001
                break
        time.sleep(3.5)
    if not out:
        raise RuntimeError("keine Lastdaten")
    return out, NOW.strftime("%Y-%m-%dT%H:%M:%SZ")


def q_last_gb():
    """Elexon Insights (BMRS), offen: GB-Verbrauch alle 5 min, Vergleich mit Vortagen."""
    von, bis = (NOW - timedelta(days=8)).strftime("%Y-%m-%d"), NOW.strftime("%Y-%m-%d")
    d = get_json(f"https://data.elexon.co.uk/bmrs/api/v1/demand/outturn?settlementDateFrom={von}&settlementDateTo={bis}&format=json", timeout=60).get("data", [])
    w = sorted((int(datetime.fromisoformat(x["startTime"].replace("Z", "+00:00")).timestamp()), x.get("initialDemandOutturn")) for x in d)
    v = _vergleich(w, 1800)
    if not v:
        raise RuntimeError("zu wenig Werte")
    v["q"] = "elexon"
    return {"GB": v}


def q_last_es():
    """Red Eléctrica (REData, offen): Spanien Echtzeit-Verbrauch gegen die eigene Vorhersage."""
    from zoneinfo import ZoneInfo
    mad = NOW.astimezone(ZoneInfo("Europe/Madrid"))   # REE liest start/end als Ortszeit
    heute = (mad - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M")
    bis = (mad + timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M")
    d = get_json(f"https://apidatos.ree.es/es/datos/demanda/demanda-tiempo-real?start_date={heute}&end_date={bis}&time_trunc=hour", timeout=40)
    reihen = {x["type"]: {v["datetime"][:16]: v["value"] for v in x["attributes"]["values"]} for x in d.get("included", [])}
    voll = {v["datetime"][:16]: v["datetime"] for x in d.get("included", []) for v in x["attributes"]["values"]}
    real, prev = reihen.get("Real") or {}, reihen.get("Prevista") or {}
    gem = sorted(k for k in real if k in prev)
    if not gem:
        raise RuntimeError("keine Werte")
    k = gem[-1]
    t = datetime.fromisoformat(voll[k].replace(".000", ""))
    vor = [real[x] for x in gem[-4:-1]]
    out = {"mw": round(real[k]), "ueblich": round(prev[k]), "abw": round((real[k] / prev[k] - 1) * 100, 1), "zeit": t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
           "alter_min": round((NOW - t).total_seconds() / 60), "q": "ree", "basis": "Vorhersage REE"}
    out["sprung"] = out["abw"]   # Vorhersage enthält Wetter/Feiertag schon
    if vor and real[k] < 0.74 * (sum(vor) / len(vor)):
        out["einbruch"] = 1
    return {"ES": out}


def _zahl_nb(x):
    try:
        return float(str(x).replace("\xa0", "").replace(" ", "").replace(",", "."))
    except ValueError:
        return None


def q_statnett(alt):
    """Statnett (driftsdata, offen): Verbrauch SE/NO/DK/FI/EE/LT/LV jetzt; Vergleich mit eigenem Verlauf (gleiche Stunde Vortage)."""
    d = get_json("https://driftsdata.statnett.no/restapi/ProductionConsumption/GetLatestDetailedOverview", timeout=40)
    kopf = [h.get("value") for h in d.get("Headers", [])]
    verbrauch = [x.get("value") for x in d.get("ConsumptionData", [])]
    verlauf = alt.get("statnett_verlauf") or {}
    jetzt = int(NOW.timestamp()) // 3600 * 3600
    out = {}
    for land, wert in zip(kopf, verbrauch):
        if not land or len(land) != 2:
            continue
        v = _zahl_nb(wert)
        if v is None:
            continue
        h = [x for x in verlauf.get(land, []) if x[0] >= jetzt - 8 * 86400 and x[0] != jetzt] + [[jetzt, v]]
        verlauf[land] = h[-200:]
        vg = _vergleich([tuple(x) for x in h], 3600)
        if vg:
            vg["q"] = "statnett"
            out[land] = vg
        else:
            out[land] = {"mw": round(v), "q": "statnett", "zeit": NOW.strftime("%Y-%m-%dT%H:%MZ"), "hinweis": "Vergleich ab 2 Tagen Verlauf"}
    return out, verlauf


def _freq_kurz(werte):
    werte = [w for w in werte if w]
    if not werte:
        return None
    mn, mx = min(werte), max(werte)
    abw = max(abs(mn - 50), abs(mx - 50))
    return {"hz": round(werte[-1], 3), "min": round(mn, 3), "max": round(mx, 3), "abw_mhz": round(abw * 1000), "stufe": 0 if abw < 0.1 else 1 if abw < 0.2 else 2 if abw < 0.5 else 3}


def q_frequenz():
    """Netzfrequenz der letzten Stunde je Synchrongebiet: Großbritannien (Elexon), Nordeuropa (Statnett)."""
    out = {}
    von = (NOW - timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        d = get_json(f"https://data.elexon.co.uk/bmrs/api/v1/system/frequency?from={von}&to={NOW.strftime('%Y-%m-%dT%H:%M:%SZ')}&format=json", timeout=40)
        f = _freq_kurz([x.get("frequency") for x in d.get("data", [])])
        if f:
            f.update({"name": "Großbritannien", "quelle": "Elexon"})
            out["GB"] = f
    except Exception:  # noqa: BLE001
        pass
    try:
        d = get_json("https://driftsdata.statnett.no/restapi/Frequency/BySecond?From=" + NOW.strftime("%Y-%m-%d"), timeout=40)
        f = _freq_kurz((d.get("Measurements") or [])[-3600:])   # letzte Stunde (1 Wert/s)
        if f:
            f.update({"name": "Nordeuropa", "quelle": "Statnett"})
            out["NORD"] = f
    except Exception:  # noqa: BLE001
        pass
    if not out:
        raise RuntimeError("keine Frequenz")
    return out


# ================= Behörden und soziale Netze =================
def q_krisinfo():
    """Krisinformation.se (schwedische Behörden, offene API): Meldungen zu Strom."""
    d = get_json("https://api.krisinformation.se/v3/news?days=2", timeout=30)
    out = []
    for x in d:
        t = (x.get("headline") or "") + " " + (x.get("preamble") or "")
        if re.search(r"elavbrott|strömavbrott|elförsörjning|strömlös", t, re.I):
            lat, lon = LAENDER["SE"][1], LAENDER["SE"][2]
            for a in x.get("area") or []:
                co = (a.get("coordinateObject") or {})
                if co.get("latitude"):
                    lat, lon = co["latitude"], co["longitude"]
            p = punkt("krisinfo", "SE", lat, lon, None, iso(x.get("published")), False, None, x.get("headline"), None, x.get("identifier"))
            if p:
                p["w"] = 1
                out.append(p)
    return out


MASTODON_TAGS = {"DE": ["stromausfall"], "NL": ["stroomstoring"], "GB": ["powercut"], "FR": ["pannedecourant", "coupuredecourant"], "ES": ["apagon"],
                 "SE": ["strömavbrott"], "PL": ["awariaprądu"], "FI": ["sähkökatko"]}


def q_mastodon():
    """Mastodon-Hashtags (öffentlich, ohne Anmeldung): Beiträge der letzten 24 h je Land."""
    out = {}
    grenze = NOW - timedelta(hours=24)
    for land, tags in MASTODON_TAGS.items():
        n, top = 0, []
        for tag in tags:
            try:
                d = get_json("https://mastodon.social/api/v1/timelines/tag/" + urllib.parse.quote(tag) + "?limit=40", timeout=20)
            except Exception:  # noqa: BLE001
                continue
            for x in d:
                z = datetime.fromisoformat(x["created_at"].replace("Z", "+00:00"))
                if z < grenze:
                    continue
                n += 1
                txt = re.sub(r"<[^>]+>", " ", x.get("content") or "")
                top.append({"t": re.sub(r"\s+", " ", txt).strip()[:160], "u": x.get("url"), "z": z.strftime("%Y-%m-%dT%H:%MZ"), "s": "Mastodon"})
            time.sleep(0.5)
        out[land] = {"n": n, "top": top[:2]}
    return out


# ================= Ebene 1: Netzbetreiber =================
def q_ukpn():
    rs = ods_alle("https://ukpowernetworks.opendatasoft.com", "ukpn-live-faults")
    out = []
    for r in rs:
        if r.get("statusid") in (3, "3") or r.get("restoreddatetime"):
            continue  # wiederhergestellt
        gp = r.get("geopoint") or {}
        lat, lon = gp.get("lat"), gp.get("lon")
        if lat is None:
            lat, lon = uk_outcode((r.get("postcodesaffected") or "").split(";")[0])
        geplant = str(r.get("powercuttype", "")).lower().startswith("planned")
        kunden = zahl(r.get("nocustomeraffected")) or zahl(r.get("noplannedcustomers"))
        out.append(punkt("ukpn", "GB", lat, lon, kunden, iso(r.get("creationdatetime") or r.get("planneddate")), geplant,
                         (r.get("postcodesaffected") or "")[:40], r.get("incidentcategorycustomerfriendlydescription") or r.get("mainmessage"),
                         iso(r.get("estimatedrestorationdate")), r.get("incidentreference")))
    return out


def q_npg():
    rs = ods_alle("https://northernpowergrid.opendatasoft.com", "live-power-cuts-data")
    out = []
    for r in rs:
        if str(r.get("isaffected", "true")).lower() == "false":
            continue
        typ = (r.get("natureofoutage") or "") + " " + (r.get("powercutcategory") or "")
        kunden = zahl(r.get("totalconfirmedpowercut")) or zahl(r.get("totalpredictedpowercut"))
        out.append(punkt("npg", "GB", r.get("lat"), r.get("lng"), kunden, iso(r.get("loggedtime")), "planned" in typ.lower(),
                         r.get("postcode") or r.get("area"), typ.strip(), iso(r.get("estimatedtimetillresolution") or r.get("etrendrange")), r.get("reference")))
    return out


def q_nged():
    url = ("https://connecteddata.nationalgrid.co.uk/dataset/d6672e1e-c684-4cea-bb78-c7e5248b62a2/resource/"
           "a1365982-4e05-463c-8304-8323a2ba0ccd/download/live_detailed_power_cuts.csv")
    out = []
    for r in csv.DictReader(io.StringIO(http(url))):
        if (r.get("status") or "").lower() in ("restored", "completed", "closed"):
            continue
        geplant = (r.get("planned") or "").lower() == "true"
        kunden = zahl(r.get("planned_outage_off")) if geplant else zahl(r.get("confirmed_off")) or zahl(r.get("predicted_off"))
        out.append(punkt("nged", "GB", r.get("location_latitude"), r.get("location_longitude"), kunden,
                         iso(r.get("planned_outage_start_date") if geplant else r.get("date_of_reported_fault")), geplant,
                         r.get("postcode"), ((r.get("category") or "") + " · " + (r.get("licence_area") or "")).strip(" ·"), iso(r.get("etr")), r.get("fault_id")))
    return out


# Weitere Netzbetreiber: Tabelle in _analyse/stromausfall-quellen.md; hier eintragen, sobald geprüft.
NETZBETREIBER = [
    ("ukpn", "UK Power Networks (London, Süd- und Ostengland)", "GB", "https://ukpowernetworks.opendatasoft.com/explore/dataset/ukpn-live-faults/", q_ukpn),
    ("npg", "Northern Powergrid (Nordostengland, Yorkshire)", "GB", "https://northernpowergrid.opendatasoft.com/explore/dataset/live-power-cuts-data/", q_npg),
    ("nged", "National Grid Electricity Distribution (Midlands, Südwest, Wales)", "GB", "https://connecteddata.nationalgrid.co.uk/dataset/live-power-cuts", q_nged),
]


# ================= Ebene 2: amtliche Warnungen =================
STROM_RE = re.compile(r"strom|blackout|energieversorgung|elektri", re.I)


def q_nina():
    """BBK MoWaS + Polizei/Feuerwehr-Warnungen; nur solche zum Thema Strom, mit Fläche (Mittelpunkt)."""
    out = []
    for quelle in ("mowas", "katwarn", "biwapp", "police"):
        try:
            liste = get_json(f"https://warnung.bund.de/api31/{quelle}/mapData.json")
        except Exception:  # noqa: BLE001
            continue
        for w in liste:
            titel = (w.get("i18nTitle") or {}).get("de", "")
            if not STROM_RE.search(titel):
                continue
            try:
                gj = get_json(f"https://warnung.bund.de/api31/warnings/{w['id']}.geojson")
                pts = []
                for f in gj.get("features", []):
                    g = f.get("geometry") or {}
                    ringe = g.get("coordinates", []) if g.get("type") == "Polygon" else [r for p in g.get("coordinates", []) for r in p] if g.get("type") == "MultiPolygon" else []
                    for ring in ringe:
                        pts += ring
                lon = sum(p[0] for p in pts) / len(pts) if pts else None
                lat = sum(p[1] for p in pts) / len(pts) if pts else None
            except Exception:  # noqa: BLE001
                lat = lon = None
            p = punkt("nina", "DE", lat, lon, None, iso(w.get("startDate")), False, None, titel, None, w.get("id"))
            if p:
                p["w"] = 1  # amtliche Warnung
                out.append(p)
    return out


# ================= Ebene 3: Lagebild je Land =================
TLD = {"GB": (".uk",), "MD": (".md",), "ME": (".me",), "UA": (".ua",), "TR": (".tr",)}


# automatisch erzeugte „möglich/Störungsliste“-Seiten ohne konkretes Ereignis
SPAM_RE = re.compile(r"Stromausfälle? möglich|Diese Störungen liegen vor|Wo es momentan zu Störungen|heute,? \d{1,2}\.\d{1,2}\.\d{2,4}|"
                     r"Jahrestag|vor einem Jahr|ein Jahr nach|Rückblick|anniversary|years? ago|il y a un an|aniversario", re.I)
# Titel über ein anderes Land zählen nicht für das Land der Zeitung (z. B. „Stromausfall in Spanien“ in deutschen Medien)
AUSLAND_DE = ["Spanien", "Portugal", "Frankreich", "Italien", "Polen", "Tschechien", "Niederlande", "Belgien", "Dänemark", "Schweden", "Norwegen",
              "Finnland", "Großbritannien", "England", "Irland", "Ukraine", "Russland", "Türkei", "Griechenland", "Kroatien", "Serbien", "Rumänien",
              "Bulgarien", "Ungarn", "Slowakei", "Slowenien", "Kosovo", "Albanien", "Moldau", "Balkan", "Iberische", "USA", "Kuba", "Chile", "Iran", "Irak",
              "Südafrika", "Pakistan", "Indien", "Venezuela", "Puerto Rico", "Argentinien", "Brasilien", "Mexiko", "Japan", "China", "Australien"]
AUSLAND_RE = {"DE": re.compile("|".join(AUSLAND_DE + ["Österreich", "Schweiz"])), "AT": re.compile("|".join(AUSLAND_DE + ["Deutschland", "Schweiz"])),
              "CH": re.compile("|".join(AUSLAND_DE + ["Deutschland", "Österreich"]))}


def stamm(b):
    b = b.replace('"', "").lower().strip()
    return b[:max(5, int(len(b) * 0.75))]


def gnews(land):
    """Schlagzeilen der letzten 24 h aus Medien des Landes (Domain-Endung), Suchwort muss im Titel stehen."""
    name, _, _, begriffe, hl, gl = LAENDER[land]
    stems = [stamm(b) for b in begriffe]
    tlds = TLD.get(land, ("." + land.lower(),))
    q = "(" + " OR ".join(begriffe) + ") when:1d"
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": q, "hl": hl, "gl": gl, "ceid": f"{gl}:{hl.split('-')[0]}"})
    root = ET.fromstring(http(url, timeout=25))
    items = []
    grenze = NOW - timedelta(hours=24)
    for it in root.iter("item"):
        try:
            d = datetime.strptime(it.findtext("pubDate", ""), "%a, %d %b %Y %H:%M:%S %Z").replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        if d < grenze:
            continue
        titel = it.findtext("title", "")
        src = it.find("source")
        dom = urllib.parse.urlparse(src.get("url", "") if src is not None else "").netloc.lower()
        if not dom.endswith(tlds) or not any(st in titel.lower() for st in stems) or SPAM_RE.search(titel) or (land in AUSLAND_RE and AUSLAND_RE[land].search(titel)):
            continue
        items.append({"t": titel[:180], "u": it.findtext("link", ""), "z": d.strftime("%Y-%m-%dT%H:%MZ"), "s": src.text if src is not None else ""})
    items.sort(key=lambda x: x["z"], reverse=True)
    return items


def q_news():
    out, fehler = {}, []
    for land in LAENDER:
        try:
            it = gnews(land)
            out[land] = {"n": len(it), "top": it[:4]}
        except Exception as e:  # noqa: BLE001
            fehler.append(f"{land}: {e}")
        time.sleep(0.6)
    if not out:
        raise RuntimeError("; ".join(fehler[:3]))
    return out, fehler


def q_gdacs():
    von = (NOW - timedelta(days=7)).strftime("%Y-%m-%d")
    d = get_json(f"https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?fromdate={von}&alertlevel=Orange;Red", timeout=60)
    out = []
    for f in d.get("features", []):
        lon, lat = (f.get("geometry") or {}).get("coordinates", [None, None])[:2]
        if not in_europa(zahl(lat), zahl(lon)):
            continue
        p = f.get("properties", {})
        out.append({"la": round(lat, 3), "lo": round(lon, 3), "typ": p.get("eventtype"), "stufe": p.get("alertlevel"), "name": p.get("eventname") or p.get("name"),
                    "land": p.get("country"), "s": iso(p.get("fromdate")), "u": (p.get("url") or {}).get("report")})
    return out


def q_copernicus():
    """Copernicus EMS Rapid Mapping: offene Aktivierungen in Europa (Unwetter, Fluten, Brände)."""
    d = get_json("https://mapping.emergency.copernicus.eu/activations/api/activations/?limit=40", timeout=60)
    out = []
    for a in d.get("results", []):
        if a.get("closed"):
            continue
        m = re.match(r"POINT \(([-\d.]+) ([-\d.]+)\)", a.get("centroid") or "")
        if not m:
            continue
        lon, lat = float(m.group(1)), float(m.group(2))
        if not in_europa(lat, lon):
            continue
        out.append({"la": round(lat, 3), "lo": round(lon, 3), "typ": (a.get("category") or {}).get("name"), "stufe": "EMS", "name": a.get("name"),
                    "land": ", ".join(c.get("short_name", "") for c in a.get("countries", [])), "s": iso(a.get("activationTime")),
                    "u": "https://mapping.emergency.copernicus.eu/activations/" + a.get("code", "") + "/"})
    return out


def q_ioda():
    """Internetausfälle je Land (IODA, Georgia Tech) als Hinweis auf großflächige Stromausfälle."""
    bis = int(NOW.timestamp())
    d = get_json(f"https://api.ioda.inetintel.cc.gatech.edu/v2/outages/summary?from={bis - 86400}&until={bis}&entityType=country", timeout=40)
    out = {}
    for e in d.get("data", []) or []:
        ent = e.get("entity") or {}
        code = (ent.get("code") or "").upper()
        if code in LAENDER:
            out[code] = {"score": round(zahl((e.get("scores") or {}).get("overall")) or 0), "n": e.get("event_cnt")}
    return out


def q_cloudflare():
    """Cloudflare Radar: von Cloudflare bestätigte Internetausfälle mit Ursache, 7 Tage.
    Nur Ursache Stromausfall zählt für die Einstufung. Schlüssel als GitHub-Secret CLOUDFLARE_RADAR_TOKEN."""
    tok = os.environ.get("CLOUDFLARE_RADAR_TOKEN", "").strip()
    if not tok:
        raise RuntimeError("kein Schlüssel (CLOUDFLARE_RADAR_TOKEN)")
    d = get_json("https://api.cloudflare.com/client/v4/radar/annotations/outages?dateRange=7d&limit=200&format=json",
                 headers={"Authorization": "Bearer " + tok}, timeout=40)
    out = {}
    for a in ((d.get("result") or {}).get("annotations") or []):
        o = a.get("outage") or {}
        ursache = str(o.get("outageCause") or "")
        if "power" not in ursache.lower():
            continue
        ende = a.get("endDate")
        for code in a.get("locations") or []:
            code = (code or "").upper()
            if code not in LAENDER:
                continue
            e = out.setdefault(code, {"aktiv": 0, "landesweit": 0, "top": []})
            if not ende:
                e["aktiv"] += 1
                if "nation" in str(o.get("outageType") or "").lower():
                    e["landesweit"] += 1
            text = (a.get("description") or "Stromausfall").strip()
            e["top"].append({"t": ("Läuft noch: " if not ende else "") + text[:160], "u": a.get("linkedUrl") or "https://radar.cloudflare.com/outage-center",
                             "z": (a.get("startDate") or "")[:16] + "Z", "s": "Cloudflare Radar (Stromausfall)"})
    return out


CF_VERKEHR_LAENDER = ["DE", "AT", "CH", "FR", "NL", "BE", "LU", "PL", "CZ", "DK", "IT", "ES", "PT", "GB"]


def q_cf_verkehr():
    """Cloudflare Radar: Internetverkehr je Land (stündlich, gegen die gleiche Stunde der letzten 7 Tage)
    und automatisch erkannte Verkehrseinbrüche (Anomalien, 2 Tage). Bricht der Verkehr plötzlich ein,
    steckt oft ein Strom- oder Netzausfall dahinter – meist Stunden vor offiziellen Meldungen."""
    tok = os.environ.get("CLOUDFLARE_RADAR_TOKEN", "").strip()
    if not tok:
        raise RuntimeError("kein Schlüssel (CLOUDFLARE_RADAR_TOKEN)")
    kopf = {"Authorization": "Bearer " + tok}
    out = {}
    for code in CF_VERKEHR_LAENDER:
        try:
            d = get_json(f"https://api.cloudflare.com/client/v4/radar/netflows/timeseries?location={code}&dateRange=8d&aggInterval=1h&format=json", headers=kopf, timeout=30)
            se = (d.get("result") or {}).get("serie_0") or {}
            ts = [int(datetime.fromisoformat(t.replace("Z", "+00:00")).timestamp()) for t in se.get("timestamps") or []]
            vals = [zahl(x) for x in se.get("values") or []]
            if len(ts) < 30:
                continue
            i = len(ts) - 2   # letzte Stunde ist oft noch unvollständig
            idx = {t: j for j, t in enumerate(ts)}
            frueher = [vals[idx[ts[i] - k * 86400]] for k in range(1, 8) if (ts[i] - k * 86400) in idx and vals[idx[ts[i] - k * 86400]]]
            if len(frueher) >= 4 and vals[i] is not None:
                ue = median(frueher)
                out[code] = {"abw": round((vals[i] / ue - 1) * 100), "zeit": datetime.fromtimestamp(ts[i], timezone.utc).strftime("%Y-%m-%dT%H:%MZ")}
        except Exception:  # noqa: BLE001
            continue
        time.sleep(0.3)
    d = get_json("https://api.cloudflare.com/client/v4/radar/traffic_anomalies?dateRange=2d&limit=200&format=json", headers=kopf, timeout=30)
    for a in ((d.get("result") or {}).get("trafficAnomalies") or []):
        code = ((a.get("locationDetails") or {}).get("code") or "").upper()
        if code in LAENDER and not a.get("endDate"):
            e = out.setdefault(code, {})
            e["anomalie"] = e.get("anomalie", 0) + 1
            e["anomalie_seit"] = a.get("startDate")
            e["anomalie_status"] = a.get("status")
    if not out:
        raise RuntimeError("keine Verkehrsdaten")
    return out


# ENTSO-E Gebotszonen (EIC) für ungeplante Kraftwerksausfälle
ENTSOE_ZONEN = {"DE": "10Y1001A1001A82H", "FR": "10YFR-RTE------C", "NL": "10YNL----------L", "BE": "10YBE----------2",
                "PL": "10YPL-AREA-----S", "CZ": "10YCZ-CEPS-----N", "AT": "10YAT-APG------L", "CH": "10YCH-SWISSGRIDZ",
                "DK": "10Y1001A1001A65H", "IT": "10YIT-GRTN-----B", "ES": "10YES-REE------0"}


def q_entsoe():
    """ENTSO-E Transparency: aktuell ungeplant nicht verfügbare Kraftwerksleistung je Land (Dokument A80, Geschäftsart A54).
    Fallen große Blöcke unerwartet aus, wird es im Netz knapp. Schlüssel: GitHub-Secret ENTSOE_TOKEN (wartet auf Freischaltung)."""
    tok = os.environ.get("ENTSOE_TOKEN", "").strip()
    if not tok:
        raise RuntimeError("wartet auf Schlüssel (ENTSOE_TOKEN)")
    import zipfile
    von = (NOW - timedelta(days=1)).strftime("%Y%m%d%H00")
    bis = (NOW + timedelta(hours=1)).strftime("%Y%m%d%H00")
    out = {}
    for land, eic in ENTSOE_ZONEN.items():
        url = ("https://web-api.tp.entsoe.eu/api?" + urllib.parse.urlencode({"securityToken": tok, "documentType": "A80", "businessType": "A54",
               "BiddingZone_Domain": eic, "periodStart": von, "periodEnd": bis}))
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as resp:
                roh = resp.read()
        except urllib.error.HTTPError as e:
            if e.code in (400, 404):   # „keine Daten“ liefert ENTSO-E als Fehler
                out[land] = {"mw": 0, "bloecke": 0}
                continue
            raise
        docs = []
        if roh[:2] == b"PK":
            with zipfile.ZipFile(io.BytesIO(roh)) as z:
                docs = [z.read(n) for n in z.namelist()]
        else:
            docs = [roh]
        mw, bloecke, gross = 0.0, 0, []
        for x in docs:
            try:
                root = ET.fromstring(x)
            except ET.ParseError:
                continue
            for tsr in root.iter():
                if not tsr.tag.endswith("TimeSeries"):
                    continue
                nenn = next((zahl(e.text) for e in tsr.iter() if e.tag.endswith("nominalP")), None)
                name = next((e.text for e in tsr.iter() if e.tag.endswith("production_RegisteredResource.name") or e.tag.endswith("registeredResource.name")), "")
                verf = None
                for per in tsr.iter():
                    if not per.tag.endswith("Available_Period"):
                        continue
                    a = next((e.text for e in per.iter() if e.tag.endswith("start")), None)
                    b = next((e.text for e in per.iter() if e.tag.endswith("end")), None)
                    if a and b and iso(a) and iso(b) and iso(a) <= NOW.strftime("%Y-%m-%dT%H:%MZ") <= iso(b):
                        verf = next((zahl(e.text) for e in per.iter() if e.tag.endswith("quantity")), None)
                if nenn and verf is not None and nenn > verf:
                    mw += nenn - verf
                    bloecke += 1
                    gross.append((round(nenn - verf), name))
        gross.sort(reverse=True)
        out[land] = {"mw": round(mw), "bloecke": bloecke, "top": [{"mw": m, "name": n} for m, n in gross[:5]]}
        time.sleep(1)
    return out


# Großbahnhöfe je Region (EVA-Nummer, Name, Breite, Länge) für die Ausfallquote der Bahn
BAHNHOEFE = [
    ("8011160", "Berlin Hbf", 52.525, 13.369), ("8002549", "Hamburg Hbf", 53.553, 10.007),
    ("8000261", "München Hbf", 48.140, 11.558), ("8000207", "Köln Hbf", 50.943, 6.959),
    ("8000105", "Frankfurt (Main) Hbf", 50.107, 8.663), ("8010205", "Leipzig Hbf", 51.346, 12.382),
    ("8000152", "Hannover Hbf", 52.377, 9.742), ("8000096", "Stuttgart Hbf", 48.784, 9.182),
    ("8010085", "Dresden Hbf", 51.040, 13.733), ("8000284", "Nürnberg Hbf", 49.446, 11.082),
    ("8000080", "Dortmund Hbf", 51.518, 7.459), ("8010101", "Erfurt Hbf", 50.973, 11.038),
    ("8010224", "Magdeburg Hbf", 52.130, 11.627), ("8010304", "Rostock Hbf", 54.078, 12.131),
    ("8012666", "Potsdam Hbf", 52.392, 13.067), ("8000050", "Bremen Hbf", 53.083, 8.813),
    ("8000199", "Kiel Hbf", 54.315, 10.132), ("8000323", "Saarbrücken Hbf", 49.241, 6.991),
    ("8000240", "Mainz Hbf", 50.001, 8.259), ("8010324", "Schwerin Hbf", 53.635, 11.407),
]


def q_bahn():
    """DB OpenBoards: Anteil ausgefallener Abfahrten je Großbahnhof (letzte 30 min bis nächste 60 min).
    Fallen in einer Region plötzlich viele Züge aus, sind oft Stellwerke oder Fahrstrom betroffen.
    Schlüssel als GitHub-Secrets DB_CLIENT_ID und DB_API_KEY."""
    cid, key = os.environ.get("DB_CLIENT_ID", "").strip(), os.environ.get("DB_API_KEY", "").strip()
    if not (cid and key):
        raise RuntimeError("keine Schlüssel (DB_CLIENT_ID, DB_API_KEY)")
    from datetime import timedelta
    von = (NOW - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
    bis = (NOW + timedelta(minutes=60)).strftime("%Y-%m-%dT%H:%M:%SZ")
    kopf = {"DB-Client-ID": cid, "DB-Api-Key": key, "Content-Type": "application/json", "Accept": "application/json"}
    out, fehler = [], []
    for eva, name, la, lo in BAHNHOEFE:
        body = json.dumps({"stopPlaceOrStation": {"evaNumbers": [eva]}, "timeWindow": {"timeStart": von, "timeEnd": bis},
                           "noCancellations": False, "maxViaStops": 0}).encode()
        try:
            d = json.loads(http("https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1/departures", headers=kopf, timeout=30, data=body))
        except Exception as e:  # noqa: BLE001
            fehler.append(f"{name}: {str(e)[:60]}")
            continue
        dep = d.get("departures") or []
        n = len(dep)
        aus = sum(1 for x in dep if x.get("cancelled"))
        out.append({"name": name, "la": la, "lo": lo, "n": n, "aus": aus,
                    "quote": round(100 * aus / n) if n else None, "stoerungen": len(d.get("disruptionCommunications") or [])})
        time.sleep(0.15)
    if not out and fehler:
        raise RuntimeError("; ".join(fehler[:3]))
    return out, fehler


def median(xs):
    xs = sorted(xs)
    return xs[len(xs) // 2] if xs else None


def ampel(land, punkte, news, ioda, warnungen, basis, last=None, cf=None, bahn=None, verkehr=None, freq=None):
    """Einstufung je Land: 0 ruhig, 1 Hinweise, 2 auffällig, 3 großflächig wahrscheinlich.
    Stufe 3 nur, wenn ein gemessenes Signal (Verbrauch, Internetverkehr, Frequenz, Kunden ohne Strom)
    von einer unabhängigen zweiten Signalart bestätigt wird. Schwache Einzelsignale (IODA, Bahn,
    Nachrichten ohne Basis, Cloudflare-Vermerk allein) heben höchstens auf Stufe 1."""
    k = sum(p.get("k") or 0 for p in punkte if p["l"] == land and not p.get("g"))
    n = (news.get(land) or {}).get("n", 0) if land in news else None
    sc = (ioda.get(land) or {}).get("score", 0)
    w = sum(1 for p in warnungen if p["l"] == land)
    b = max(1, basis or 0)
    nn = n or 0
    vk = verkehr or {}
    cf = cf or {}
    lt = last or {}
    frisch = (lt.get("alter_min") or 0) <= 360
    la = None if (lt.get("unsicher") or not frisch) else lt.get("sprung", lt.get("abw"))
    rs = lt.get("rauschen") or 0
    hoch = sum(1 for x in (bahn or []) if (x.get("n") or 0) >= 8 and (x.get("quote") or 0) >= 40) if land == "DE" else 0
    news_hoch = basis is not None and nn >= max(10, 2.5 * b)
    news_sehr = basis is not None and nn >= max(30, 4 * b)
    # gemessene Signale
    m_last = la is not None and (la <= -max(15, 3 * rs) or (lt.get("einbruch") and la <= -10))
    m_last_stark = la is not None and la <= -max(30, 4 * rs)
    m_verkehr = (vk.get("abw") or 0) <= -30 and bool(vk.get("anomalie") or (vk.get("abw") or 0) <= -50)
    m_freq = (freq or {}).get("stufe", 0) >= 2
    m_kunden = k >= 20000
    gemessen = [x for x, v in (("Verbrauch", m_last), ("Internetverkehr", m_verkehr), ("Netzfrequenz", m_freq), ("Kunden ohne Strom", m_kunden)) if v]
    # Bestätigungen (andere Signalart)
    bestaetigung = [x for x, v in (("Behördenwarnung", w > 0), ("Nachrichten", basis is not None and nn >= max(5, 2 * b)), ("Cloudflare-Ausfall", bool(cf.get("aktiv"))),
                                   ("Bahn", hoch >= 3), ("IODA", sc >= 5000), ("Verkehrsanomalie", bool(vk.get("anomalie")))) if v]
    stufe = 0
    if k > 0 or w or (nn >= (max(3, 1.5 * b) if basis is not None else 3)) or sc >= 5000 or hoch >= 3 or vk.get("anomalie") or cf.get("aktiv"):
        stufe = 1
    if gemessen or w >= 2 or news_hoch or (cf.get("aktiv") and (bestaetigung[1:] if bestaetigung else [])):
        stufe = 2
    zwei = len(set(gemessen) | set(bestaetigung)) >= 2
    if (gemessen and zwei and (m_last_stark or m_verkehr or m_freq or k >= 200000)) or k >= 200000 or (news_sehr and gemessen):
        stufe = 3
    return {"stufe": stufe, "kunden": k, "news": n, "basis": basis, "ioda": sc, "warnungen": w, "last": last, "cf": cf.get("aktiv", 0), "verkehr": vk or None,
            "gruende": gemessen + [x for x in bestaetigung if x not in gemessen]}


def lauf(alt=None):
    alt = alt or {}
    quellen, punkte, warnungen = [], [], []

    def versuch(qid, name, land, link, fn):
        t0 = time.time()
        if t0 - START > BUDGET_S:
            quellen.append({"id": qid, "name": name, "land": land, "link": link, "ok": False, "fehler": "übersprungen (Zeitbudget des Laufs erschöpft)", "budget": 1})
            return None
        try:
            res = fn()
            quellen.append({"id": qid, "name": name, "land": land, "link": link, "ok": True, "n": len(res) if hasattr(res, "__len__") else None, "ms": int((time.time() - t0) * 1000)})
            return res
        except Exception as e:  # noqa: BLE001
            quellen.append({"id": qid, "name": name, "land": land, "link": link, "ok": False, "fehler": str(e)[:160]})
            return None

    # Reihenfolge: schnelle Messquellen zuerst, langsame (Energy-Charts, Nachrichten) zuletzt -> bei Zeitnot fehlt nur Langsames
    last = {}
    frequenz = versuch("frequenz", "Netzfrequenz GB (Elexon) und Nordeuropa (Statnett)", "EU", "https://data.elexon.co.uk", q_frequenz) or {}
    last.update(versuch("last_gb", "Elexon: Verbrauch Großbritannien (5 min)", "GB", "https://bmrs.elexon.co.uk", q_last_gb) or {})
    last.update(versuch("last_es", "Red Eléctrica: Verbrauch Spanien gegen Vorhersage", "ES", "https://www.ree.es/es/datos", q_last_es) or {})
    r = versuch("statnett", "Statnett: Verbrauch Nordeuropa und Baltikum (live)", "NORD", "https://driftsdata.statnett.no", lambda: q_statnett(alt))
    statnett_verlauf = alt.get("statnett_verlauf") or {}
    statnett = {}
    if r:
        statnett = r[0]; statnett_verlauf = r[1]; quellen[-1]["n"] = len(r[0])
    warnungen = [p for p in (versuch("nina", "NINA / BBK Warnungen (Strom)", "DE", "https://warnung.bund.de", q_nina) or []) if p]
    warnungen += [p for p in (versuch("krisinfo", "Krisinformation.se (Schweden, Behörden)", "SE", "https://www.krisinformation.se", q_krisinfo) or []) if p]
    cfl = versuch("cloudflare", "Cloudflare Radar: bestätigte Ausfälle mit Ursache Strom (7 Tage)", "EU", "https://radar.cloudflare.com/outage-center", q_cloudflare) or {}
    verkehr = versuch("cf_verkehr", "Cloudflare Radar: Internetverkehr je Land (stündlich) und Verkehrseinbrüche", "EU", "https://radar.cloudflare.com", q_cf_verkehr) or {}
    ioda = versuch("ioda", "IODA Internetausfälle je Land (Georgia Tech)", "EU", "https://ioda.inetintel.cc.gatech.edu", q_ioda) or {}
    for qid, name, land, link, fn in NETZBETREIBER:
        res = versuch(qid, name, land, link, fn)
        punkte += [p for p in (res or []) if p]
    bres = versuch("bahn", "Deutsche Bahn OpenBoards: Zugausfälle an 20 Großbahnhöfen", "DE", "https://developers.deutschebahn.com/db-api-marketplace/apis/product/open-boards", q_bahn)
    bahn = []
    if bres:
        bahn = bres[0]; quellen[-1]["n"] = len(bahn)
        if bres[1]:
            quellen[-1]["hinweis"] = f"{len(bres[1])} Bahnhöfe ohne Antwort: " + "; ".join(bres[1][:2])
    kw = versuch("entsoe", "ENTSO-E: ungeplant ausgefallene Kraftwerksleistung je Land", "EU", "https://transparency.entsoe.eu", q_entsoe) or {}
    masto = versuch("mastodon", "Mastodon-Hashtags (24 h)", "EU", "https://mastodon.social", q_mastodon) or {}
    if masto:
        quellen[-1]["n"] = sum(v["n"] for v in masto.values())
    gdacs = versuch("gdacs", "GDACS Katastrophen (UN/EU JRC), 7 Tage", "EU", "https://www.gdacs.org", q_gdacs) or []
    gdacs += versuch("ems", "Copernicus EMS Aktivierungen (EU)", "EU", "https://mapping.emergency.copernicus.eu", q_copernicus) or []
    nres = versuch("news", "Google News, 24 h, je Landessprache", "EU", "https://news.google.com", q_news)
    news, news_fehler = (nres if nres else ({}, []))
    if nres and news_fehler:
        quellen[-1]["hinweis"] = f"{len(news_fehler)} Länder ohne Antwort"
    if nres:
        quellen[-1]["n"] = sum(v["n"] for v in news.values())
    r = versuch("last_ec", "Energy-Charts: Stromverbrauch je Land (ENTSO-E), Vergleich mit Vortagen", "EU", "https://www.energy-charts.info", lambda: q_last_ec(alt))
    ec_stand = None
    if r:
        last.update({k: v for k, v in r[0].items() if k not in last}); ec_stand = r[1]; quellen[-1]["n"] = len(r[0])
    for k, v in statnett.items():
        if "abw" in v or k not in last:
            last[k] = v
    for v in last.values():
        if isinstance(v, dict) and v.get("zeit"):
            try:
                v["alter_min"] = round((NOW - datetime.fromisoformat(v["zeit"].replace("Z", "+00:00"))).total_seconds() / 60)
            except ValueError:
                pass
    # Länder, deren Verbrauchswert älter als 3 h ist, werden nicht bewertet (fehlende Daten sind kein „normal“)
    veraltet = sorted(k for k, v in last.items() if (v.get("alter_min") or 0) > 360)

    # Fallen mehrere Quellen mit Servern auf dem europäischen Festland gleichzeitig aus, ist das selbst ein Warnzeichen
    festland = {"last_ec": "Energy-Charts (Freiburg)", "nina": "NINA (Bonn)", "last_es": "Red Eléctrica (Madrid)",
                "krisinfo": "Krisinformation (Stockholm)", "gdacs": "GDACS (Ispra)", "ems": "Copernicus EMS"}
    weg = [festland[q["id"]] for q in quellen if q["id"] in festland and not q["ok"] and not q.get("budget")]
    quellen_alarm = weg if len(weg) >= 3 else []

    # gleiche Störung mehrfach (je Postleitzahl ein Eintrag) zusammenfassen
    seen, uniq = set(), []
    for p in punkte:
        key = (p["q"], p.get("r")) if p.get("r") else id(p)
        if key in seen:
            continue
        seen.add(key)
        uniq.append(p)
    punkte = uniq
    punkte.sort(key=lambda p: (p.get("g", 0), -(p.get("k") or 0)))
    gesamt = len(punkte)
    punkte = punkte[:MAX_PUNKTE]
    # Nachrichten-Verlauf je Land (stündlich, 7 Tage) für die Basis
    verlauf = alt.get("news_verlauf") or {}
    grenze = int(NOW.timestamp()) - 7 * 86400
    for code in LAENDER:
        v = [x for x in verlauf.get(code, []) if x[0] >= grenze]
        if code in news:
            v.append([int(NOW.timestamp()), news[code]["n"]])
        verlauf[code] = v[-200:]
    laender = {}
    for code, (name, lat, lon, *_r) in LAENDER.items():
        hist = [x[1] for x in verlauf.get(code, [])[:-1]]
        fq = frequenz.get("GB") if code == "GB" else frequenz.get("NORD") if code in ("NO", "SE", "FI") else None
        a = ampel(code, punkte, news, ioda, warnungen, median(hist) if len(hist) >= 6 else None, last.get(code), cfl.get(code), bahn, verkehr.get(code), fq)
        if masto.get(code, {}).get("n"):
            a["social"] = masto[code]["n"]
        a.update({"name": name, "la": lat, "lo": lon, "top": (cfl.get(code) or {}).get("top", [])[:3] + (news.get(code) or {}).get("top", []) + (masto.get(code) or {}).get("top", []),
                  "punkte": sum(1 for p in punkte if p["l"] == code)})
        laender[code] = a
    return {"stand": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "quellen": quellen, "punkte": punkte, "punkte_gesamt": gesamt,
            "warnungen": warnungen, "gdacs": gdacs, "laender": laender, "news_verlauf": verlauf,
            "last": {**last, "_ec_stand": ec_stand or (alt.get("last") or {}).get("_ec_stand")}, "statnett_verlauf": statnett_verlauf, "frequenz": frequenz, "bahn": bahn, "kraftwerksausfall": kw, "quellen_alarm": quellen_alarm, "veraltet": veraltet,
            "laufzeit_s": round(time.time() - START),
            "abdeckung": sorted({p["l"] for p in punkte} | {"DE"}),
            "hinweis": "Genaue Punkte nur, wo Netzbetreiber offene Live-Daten anbieten. Übrige Länder: Lagebild aus Nachrichten der letzten 24 h, Katastrophenmeldungen und Internetausfällen."}


if __name__ == "__main__":
    import sys
    d = lauf()
    print(json.dumps({k: v for k, v in d.items() if k in ("quellen", "punkte_gesamt", "abdeckung")}, ensure_ascii=False, indent=1))
    print({c: (v["stufe"], v["news"], v["kunden"]) for c, v in d["laender"].items() if v["stufe"]})
    if len(sys.argv) > 1:
        json.dump(d, open(sys.argv[1], "w"), ensure_ascii=False)
