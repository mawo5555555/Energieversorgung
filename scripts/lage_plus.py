"""Zusatzdaten für Karte, Lage-Kopf und Strom-Reiter (v1.5.0) → data/strom_plus.json.
Quellen (alle frei): Energy-Charts (Fraunhofer ISE, CC BY 4.0) cbpf/signal/ren_share_forecast/public_power/price, Bright Sky (DWD-Warnungen, DWD Open Data),
StromGedacht (TransnetBW), SMARD (BNetzA, CC BY 4.0). Jeder Abschnitt fällt einzeln aus (Feld „fehler“), der Rest bleibt."""
import bisect, json, os, time
from datetime import datetime, timezone, timedelta

EC = "https://api.energy-charts.info"
SMARD = "https://www.smard.de/app/chart_data"

# Mix-Gruppen (Energy-Charts-Namen)
ERNEUERBAR = {"Wind onshore": "Wind an Land", "Wind offshore": "Wind auf See", "Solar": "Sonne", "Biomass": "Biomasse", "Hydro Run-of-River": "Laufwasser",
              "Hydro water reservoir": "Speicherwasser", "Geothermal": "Erdwärme"}
FOSSIL = {"Fossil brown coal / lignite": "Braunkohle", "Fossil hard coal": "Steinkohle", "Fossil gas": "Erdgas", "Fossil coal-derived gas": "Kuppelgas",
          "Fossil oil": "Öl", "Waste": "Abfall", "Others": "Sonstige"}
SPEICHER = {"Hydro pumped storage": "Pumpspeicher"}
CO2_G_KWH = {"Fossil brown coal / lignite": 1100, "Fossil hard coal": 900, "Fossil gas": 400, "Fossil coal-derived gas": 400, "Fossil oil": 700, "Waste": 250, "Others": 300}

# Punkte je Bundesland für DWD-Warnungen (Bright Sky ordnet dem Punkt die Warnzelle zu)
DWD_PUNKTE = {
    "Schleswig-Holstein": [(54.32, 10.14)], "Hamburg": [(53.55, 10.0)], "Niedersachsen": [(52.37, 9.73), (53.14, 8.21)], "Bremen": [(53.08, 8.8)],
    "Nordrhein-Westfalen": [(51.23, 6.78), (51.96, 7.63)], "Hessen": [(50.11, 8.68)], "Rheinland-Pfalz": [(50.0, 8.27)], "Baden-Württemberg": [(48.78, 9.18), (47.66, 9.18)],
    "Bayern": [(48.14, 11.58), (49.45, 11.08)], "Saarland": [(49.24, 6.99)], "Berlin": [(52.52, 13.4)], "Brandenburg": [(52.4, 13.07), (51.76, 14.33), (53.0, 12.9)],
    "Mecklenburg-Vorpommern": [(53.63, 11.41), (54.09, 12.13)], "Sachsen": [(51.05, 13.74)], "Sachsen-Anhalt": [(52.13, 11.63)], "Thüringen": [(50.98, 11.03)]}
STUFE = {"minor": 1, "moderate": 2, "severe": 3, "extreme": 4}


def _tag_start_berlin():
    from zoneinfo import ZoneInfo
    z = ZoneInfo("Europe/Berlin")
    return int(datetime.now(z).replace(hour=0, minute=0, second=0, microsecond=0).astimezone(timezone.utc).timestamp())


def _letzter(liste):
    for i in range(len(liste) - 1, -1, -1):
        if liste[i] is not None:
            return i
    return None


def grenzfluss(ec_hole):
    d = ec_hole(f"{EC}/cbpf?country=de")
    t = d["unix_seconds"]
    ziel = {}
    for c in d["countries"]:
        i = _letzter(c["data"])
        if i is None:
            continue
        ziel[c["name"]] = {"gw": round(c["data"][i], 2), "ts": t[i],
                           "mittel_24h_gw": round(sum(x for x in c["data"][-96:] if x is not None) / max(1, len([x for x in c["data"][-96:] if x is not None])), 2)}
    summe = ziel.pop("sum", None)
    return {"laender": ziel, "summe_gw": summe["gw"] if summe else None, "ts": summe["ts"] if summe else None,
            "vorzeichen": "positiv = Import nach Deutschland, negativ = Export", "quelle": "Energy-Charts (Fraunhofer ISE), physikalische Flüsse", "lizenz": "CC BY 4.0"}


def ampel(ec_hole):
    s = ec_hole(f"{EC}/signal?country=de")
    t = s["unix_seconds"]; now = time.time()
    i = max([k for k, x in enumerate(t) if x <= now] or [0])
    verlauf = [[t[k], s["signal"][k], s["share"][k]] for k in range(len(t)) if s["signal"][k] is not None]
    return {"signal": s["signal"][i], "anteil_prozent": s["share"][i], "ts": t[i], "verlauf": verlauf[::4], "bedeutung": "0 rot (wenig Erneuerbare) · 1 gelb · 2 grün · 3 sehr grün (Energy-Charts Stromampel)",
            "quelle": "Energy-Charts (Fraunhofer ISE)", "lizenz": "CC BY 4.0"}


def ren_prognose(ec_hole):
    s = ec_hole(f"{EC}/ren_share_forecast?country=de")
    t = s["unix_seconds"]; now = time.time() - 900
    def ent(name, k):
        v = s.get(name) or []
        return v[k] if k < len(v) else None
    zeilen = [[t[k], s["ren_share"][k], ent("wind_onshore_share", k), ent("wind_offshore_share", k), ent("solar_share", k)] for k in range(len(t)) if s["ren_share"][k] is not None]
    # Stundenwerte
    h = [z for z in zeilen if z[0] % 3600 == 0]
    return {"spalten": ["ts", "ren", "wind_land", "wind_see", "solar"], "stunden": h, "jetzt_ts": int(now),
            "hinweis": "Anteil der Erneuerbaren an der Last (Prognose, Energy-Charts)", "quelle": "Energy-Charts (Fraunhofer ISE)", "lizenz": "CC BY 4.0"}


def dwd(get_json):
    laender, gesehen = {}, {}
    for land, pkt in DWD_PUNKTE.items():
        eintraege = []
        for la, lo in pkt:
            try:
                d = get_json(f"https://api.brightsky.dev/alerts?lat={la}&lon={lo}", timeout=30)
            except Exception:  # noqa: BLE001
                continue
            for a in d.get("alerts", []):
                aid = a.get("alert_id") or a.get("id")
                if aid in gesehen:
                    continue
                gesehen[aid] = 1
                eintraege.append({"id": aid, "ereignis": a.get("event_de") or a.get("event_en"), "stufe": STUFE.get(a.get("severity"), 0), "titel": a.get("headline_de"),
                                  "text": (a.get("description_de") or "")[:300], "ab": a.get("onset"), "bis": a.get("expires")})
            time.sleep(0.15)
        eintraege.sort(key=lambda e: -e["stufe"])
        laender[land] = {"stufe": max([e["stufe"] for e in eintraege] or [0]), "warnungen": eintraege[:6], "anzahl": len(eintraege)}
    return {"laender": laender, "anzahl_ab_stufe2": sum(1 for l in laender.values() for e in l["warnungen"] if e["stufe"] >= 2),
            "quelle": "Deutscher Wetterdienst über Bright Sky", "lizenz": "DWD Open Data (GeoNutzV)"}


def stromgedacht(get_json):
    now = get_json("https://api.stromgedacht.de/v1/now?zip=70173", timeout=30)
    vor = []
    try:
        d = get_json("https://api.stromgedacht.de/v1/statesRelative?zip=70173&hoursInPast=0&hoursInFuture=24", timeout=30)
        vor = [{"von": x["from"], "bis": x["to"], "state": x["state"]} for x in d.get("states", [])]
    except Exception:  # noqa: BLE001
        pass
    return {"state": now.get("state"), "vorschau": vor, "gebiet": "TransnetBW (Baden-Württemberg)",
            "bedeutung": {"-1": "Strom reichlich (supergrün)", "1": "Normalbetrieb (grün)", "2": "Netz angespannt (gelb)", "3": "Strom sparen (orange)", "4": "Strom dringend sparen (rot)"},
            "quelle": "StromGedacht (TransnetBW)", "lizenz": "frei nutzbar mit Quellenangabe"}


def heute(ec_hole):
    t0 = _tag_start_berlin()
    tag = (datetime.fromtimestamp(t0, timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%d")
    bis = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    d = ec_hole(f"{EC}/public_power?country=de&start={tag}&end={bis}")
    t = d["unix_seconds"]
    pt = {p["name"]: p["data"] for p in d["production_types"]}
    idx = [k for k in range(len(t)) if t[k] >= t0]
    if not idx:
        raise ValueError("keine Werte seit Mitternacht")
    dt_h = (t[1] - t[0]) / 3600 if len(t) > 1 else 0.25
    gwh = {}
    for n, v in pt.items():
        if n in ("Load", "Residual load", "Renewable share of load", "Renewable share of generation", "Cross border electricity trading"):
            continue
        gwh[n] = sum(max(0, v[k]) for k in idx if v[k] is not None) * dt_h / 1000
    last_gwh = sum(pt["Load"][k] for k in idx if pt["Load"][k] is not None) * dt_h / 1000
    erz_ren = sum(gwh.get(n, 0) for n in ERNEUERBAR)
    erz_ges = sum(v for n, v in gwh.items() if n != "Hydro pumped storage consumption")
    co2 = sum(gwh.get(n, 0) * g for n, g in CO2_G_KWH.items())   # GWh * g/kWh = t
    # Börsenwert
    boersen, preis_ct = None, None
    try:
        p = ec_hole(f"{EC}/price?bzn=DE-LU&start={tag}&end={bis}")
        pts, pv = p["unix_seconds"], p["price"]
        wert = 0.0; mwh = 0.0
        for k in idx:
            if pt["Load"][k] is None:
                continue
            j = bisect.bisect_right(pts, t[k]) - 1
            if j < 0 or pv[j] is None:
                continue
            e = pt["Load"][k] * dt_h
            wert += e * pv[j]; mwh += e
        if mwh:
            boersen = round(wert / 1e6, 2); preis_ct = round(wert / mwh / 10, 2)
    except Exception:  # noqa: BLE001
        pass
    # Mix jetzt: letzter Zeitpunkt mit Last und Solar/Wind
    j = max(k for k in range(len(t)) if pt["Load"][k] is not None and pt["Wind onshore"][k] is not None)
    def g(namen):
        return [{"n": s, "mw": round(pt[e][j])} for e, s in namen.items() if e in pt and pt[e][j] is not None and round(pt[e][j]) != 0]
    mix = {"ts": t[j], "erneuerbar": g(ERNEUERBAR), "speicher": g(SPEICHER), "fossil": g(FOSSIL), "last_mw": round(pt["Load"][j]),
           "ren_anteil_last_prozent": pt["Renewable share of load"][j], "handel_mw": round(pt["Cross border electricity trading"][j]) if pt["Cross border electricity trading"][j] is not None else None}
    return {"mix_jetzt": mix, "seit_mitternacht": {"seit_ts": t0, "bis_ts": t[idx[-1]], "verbrauch_gwh": round(last_gwh, 1), "erzeugung_gwh": round(erz_ges, 1),
            "erneuerbar_gwh": round(erz_ren, 1), "ren_anteil_last_prozent": round(erz_ren / last_gwh * 100, 1) if last_gwh else None,
            "co2_t": round(co2), "co2_g_kwh": round(co2 / erz_ges) if erz_ges else None, "boersenwert_mio_eur": boersen, "preis_ct_kwh": preis_ct,
            "nach_typ_gwh": {n: round(v, 1) for n, v in gwh.items() if v > 0.05}},
            "hinweis_co2": "Grobe direkte Emissionsfaktoren (Braunkohle 1100, Steinkohle 900, Gas 400, Öl 700 g/kWh), ohne Vorkette; Börsenwert = Last × Day-Ahead-Preis.",
            "quelle": "Energy-Charts (Fraunhofer ISE) / SMARD", "lizenz": "CC BY 4.0"}


def installiert(ec_hole):
    """Installierte Leistung je Typ (GW, jüngster Wert bis zum laufenden Jahr) – Grundlage der „geschätzten Auslastung“ je Typ."""
    d = ec_hole(f"{EC}/installed_power?country=de&time_step=yearly&installation_decommission=false")
    jahre = [int(x) for x in d["time"]]
    heute = datetime.now(timezone.utc).year
    out = {}
    for pt in d["production_types"]:
        werte = [(j, v) for j, v in zip(jahre, pt["data"]) if v is not None and j <= heute]
        if werte:
            out[pt["name"]] = {"gw": round(werte[-1][1], 1), "jahr": werte[-1][0]}
    return {"gw": out, "quelle": "Energy-Charts (Fraunhofer ISE)", "lizenz": "CC BY 4.0"}


def region_wetter(get_json):
    """Aktuelles Wetter auf einem 0,2°-Raster über Oberhavel und Nachbarkreisen (Open-Meteo, CC BY 4.0) – Grundlage der geschätzten Wind-/PV-Leistung im Browser."""
    la0, lo0, d, na, no = 52.3, 11.9, 0.2, 8, 14
    las, los = [], []
    for i in range(na):
        for j in range(no):
            las.append(round(la0 + i * d, 2)); los.append(round(lo0 + j * d, 2))
    url = ("https://api.open-meteo.com/v1/forecast?latitude=" + ",".join(map(str, las)) + "&longitude=" + ",".join(map(str, los)) +
           "&current=wind_speed_100m,wind_speed_120m,shortwave_radiation,temperature_2m&wind_speed_unit=ms&timezone=UTC")
    r = get_json(url, timeout=60)
    r = r if isinstance(r, list) else [r]
    if len(r) != na * no:
        raise ValueError(f"Raster unvollständig: {len(r)}")
    pk = [[c["current"].get("wind_speed_100m"), c["current"].get("wind_speed_120m"), c["current"].get("shortwave_radiation"), c["current"].get("temperature_2m")] for c in r]
    return {"raster": {"la0": la0, "lo0": lo0, "d": d, "na": na, "no": no}, "spalten": ["wind100", "wind120", "ghi", "temp"], "punkte": pk, "zeit": r[0]["current"]["time"] + "Z",
            "quelle": "Open-Meteo.com (Wettermodelle, u. a. DWD ICON)", "lizenz": "CC BY 4.0"}


# ---------- B4 ----------
def _smard(get_json, fid, region, res, wochen):
    idx = get_json(f"{SMARD}/{fid}/{region}/index_{res}.json")["timestamps"]
    rows = {}
    for ts in idx[-wochen:]:
        try:
            for t, v in get_json(f"{SMARD}/{fid}/{region}/{fid}_{region}_{res}_{ts}.json")["series"]:
                if v is not None:
                    rows[t] = v
        except Exception:  # noqa: BLE001
            pass
    return rows


def pumpspeicher(get_json):
    """Füllstand-Schätzung: SMARD 4070 (Erzeugung) und 4387 (Verbrauch) stündlich über ~10 Wochen aufsummiert (Wirkungsgrad 0,75),
    dargestellt relativ zur Spanne der Reihe. Das ist eine Modellrechnung, keine Messung der Betreiber."""
    gen = _smard(get_json, 4070, "DE", "hour", 10); pump = _smard(get_json, 4387, "DE", "hour", 10)
    ts = sorted(set(gen) | set(pump))
    ts = [t for t in ts if t in pump or t in gen]
    if len(ts) < 500:
        raise ValueError("zu wenig Pumpspeicher-Daten")
    lvl, kum = [], 0.0
    for t in ts:
        kum += pump.get(t, 0) * 0.75 - gen.get(t, 0)
        lvl.append(kum)
    lo, hi = min(lvl), max(lvl)
    spanne = max(hi - lo, 1)
    # Ein Pumpspeicher-Bestand von ~37 GWh (DE) begrenzt die Spanne; Drift durch Zuflüsse wird nicht herausgerechnet.
    prozent = [round((v - lo) / spanne * 100, 1) for v in lvl]
    letzte = [[ts[k] // 1000, prozent[k]] for k in range(len(ts)) if ts[k] >= ts[-1] - 7 * 86400000 and (ts[k] // 3600000) % 3 == 0]
    return {"fuell_prozent": prozent[-1], "ts": ts[-1] // 1000, "verlauf_7t": letzte, "netto_24h_gwh": round(sum(pump.get(t, 0) * 0.75 - gen.get(t, 0) for t in ts if t >= ts[-1] - 86400000) / 1000, 2),
            "kapazitaet_gwh": 37, "hinweis": "Schätzung aus Erzeugung und Verbrauch der Pumpspeicher (SMARD), Wirkungsgrad 0,75, relativ zur Spanne der letzten ~10 Wochen. Keine Messung.",
            "quelle": "Bundesnetzagentur | SMARD.de", "lizenz": "CC BY 4.0"}


def regelzonen(get_json):
    out = {}
    for rz in ("50Hertz", "Amprion", "TenneT", "TransnetBW"):
        r = _smard(get_json, 410, rz, "quarterhour", 1)
        if r:
            t = max(r)
            out[rz] = {"last_mw": round(r[t] * 4), "ts": t // 1000}
    if not out:
        raise ValueError("keine Regelzonen-Last")
    return {"zonen": out, "quelle": "Bundesnetzagentur | SMARD.de", "lizenz": "CC BY 4.0"}


def belastungsindex(teile, frequenz):
    """Eigene Näherung 0–100 aus Last, Windeinspeisung (Nord-Süd-Transport), Frequenzabweichung, Grenzfluss. Gewichte 30/30/20/20."""
    try:
        mix = teile["heute"]["mix_jetzt"]
        last = mix["last_mw"]
        wind = sum(x["mw"] for x in mix["erneuerbar"] if x["n"].startswith("Wind"))
        grenz = abs(teile["grenzfluss"]["summe_gw"] or 0) * 1000
        df = abs(((frequenz or {}).get("hz") or 50) - 50) * 1000 if isinstance(frequenz, dict) else 0
        k = {"last": min(100, last / 70000 * 100), "wind": min(100, wind / 45000 * 100), "frequenz": min(100, df / 100 * 100), "grenzfluss": min(100, grenz / 15000 * 100)}
        w = {"last": .3, "wind": .3, "frequenz": .2, "grenzfluss": .2}
        idx = round(sum(k[a] * w[a] for a in k))
        return {"index": idx, "stufe": "niedrig" if idx < 35 else "mittel" if idx < 60 else "hoch", "teile": {a: round(v) for a, v in k.items()}, "gewichte": w,
                "hinweis": "Eigene Näherung (Last/70 GW, Wind/45 GW, Frequenzabweichung/100 mHz, Grenzfluss/15 GW), kein amtlicher Wert."}
    except Exception as e:  # noqa: BLE001
        return {"fehler": str(e)[:120]}


def lauf(get_json, ec_hole, frequenz_obj=None):
    out, fehler = {}, {}
    schritte = [("grenzfluss", lambda: grenzfluss(ec_hole)), ("ampel", lambda: ampel(ec_hole)), ("ren_prognose", lambda: ren_prognose(ec_hole)), ("heute", lambda: heute(ec_hole)), ("region_wetter", lambda: region_wetter(get_json)), ("installiert", lambda: installiert(ec_hole)),
                ("dwd", lambda: dwd(get_json)), ("stromgedacht", lambda: stromgedacht(get_json)), ("pumpspeicher", lambda: pumpspeicher(get_json)), ("regelzonen", lambda: regelzonen(get_json))]
    for n, f in schritte:
        try:
            out[n] = f()
        except Exception as e:  # noqa: BLE001
            fehler[n] = f"{type(e).__name__}: {e}"[:200]
            print("FEHL strom_plus", n, fehler[n])
    if "heute" in out and "grenzfluss" in out:
        out["belastung"] = belastungsindex(out, frequenz_obj)
    quellen = [{"name": "Energy-Charts (Fraunhofer ISE)", "lizenz": "CC BY 4.0", "teile": ["grenzfluss", "ampel", "ren_prognose", "heute", "installiert"]},
               {"name": "Deutscher Wetterdienst über Bright Sky", "lizenz": "DWD Open Data (GeoNutzV)", "teile": ["dwd"]},
               {"name": "Open-Meteo.com", "lizenz": "CC BY 4.0", "teile": ["region_wetter"]},
               {"name": "StromGedacht (TransnetBW)", "lizenz": "frei nutzbar mit Quellenangabe", "teile": ["stromgedacht"]},
               {"name": "Bundesnetzagentur | SMARD.de", "lizenz": "CC BY 4.0", "teile": ["pumpspeicher", "regelzonen"]}]
    res = {"stand": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "quellen": quellen, **out}
    if fehler:
        res["fehler_teile"] = fehler
        if len(fehler) == len(schritte):
            raise RuntimeError("alle Teile fehlgeschlagen: " + json.dumps(fehler)[:300])
    return res
