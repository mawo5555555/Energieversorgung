#!/usr/bin/env python3
"""Großanlagen ≥ 10 MW aus dem Marktstammdatenregister (BNetzA, dl-de/by-2-0) → data/anlagen.json.
- Einheiten > 10 MW Bruttoleistung, „In Betrieb“, mit Koordinaten (Solar, Speicher, Wasser, Biomasse, Offshore-Wind ...).
- Wärmekraftwerke (Kohle, Gas, Müll ...) sind im MaStR ohne Koordinaten: Lage = Mitte von PLZ bzw. Landkreis (GeoNames, CC BY 4.0), Kennzeichen g=0.
- Windparks (an Land und See): Einheiten je Windparkname summiert, Park ab 10 MW.
Monatlich per .github/workflows/anlagen.yml. Schreibt nur bei plausibler Ausbeute (sonst bleibt der alte Stand)."""
import io, json, re, sys, time, zipfile, pathlib, urllib.request, urllib.parse, datetime, collections

ROOT = pathlib.Path(__file__).resolve().parent.parent
B = "https://www.marktstammdatenregister.de/MaStR/Einheit/EinheitJson/GetErweiterteOeffentlicheEinheitStromerzeugung"
UA = {"User-Agent": "energie-brandenburg-app/1.5 (Open-Data-Abruf)"}

def holen(url, versuche=4, timeout=120):
    for i in range(versuche):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout).read()
        except Exception as e:
            if i == versuche - 1: raise
            time.sleep(5 * (i + 1))

def seiten(filter_, size=5000):
    p, total, out = 1, None, []
    while True:
        q = urllib.parse.urlencode({"sort": "", "page": p, "pageSize": size, "filter": filter_})
        d = json.loads(holen(B + "?" + q))
        total = d.get("Total", 0); out += d.get("Data", [])
        if len(out) >= total or not d.get("Data"): break
        p += 1
    return out

def jahr(s):
    m = re.search(r"-?\d+", s or ""); 
    if not m: return None
    try: return datetime.datetime.fromtimestamp(int(m.group()) / 1000, datetime.timezone.utc).year
    except Exception: return None

def plz_tabelle():
    z = zipfile.ZipFile(io.BytesIO(holen("https://download.geonames.org/export/zip/DE.zip")))
    acc = collections.defaultdict(list)
    for z_ in z.read("DE.txt").decode("utf-8").splitlines():
        t = z_.split("\t")
        if len(t) > 10 and t[9] and t[10]:
            acc[t[1]].append((float(t[9]), float(t[10])))
            if t[8]: acc["K" + t[8].zfill(5)].append((float(t[9]), float(t[10])))   # Kreisschlüssel (5 Stellen)
    return {k: (sum(a for a, _ in v) / len(v), sum(b for _, b in v) / len(v)) for k, v in acc.items()}

TYP = {"Solare Strahlungsenergie": "pv", "Wind": "wind", "Wasser": "wasser", "Biomasse": "bio", "Speicher": "speicher", "Braunkohle": "braunkohle",
       "Steinkohle": "steinkohle", "Erdgas": "gas", "andere Gase": "gas", "Druck aus Gasleitungen": "gas", "Mineralölprodukte": "oel", "nicht biogener Abfall": "muell", "Wärme": "sonst"}

def main():
    alt = ROOT / "data/anlagen.json"
    gross = [x for x in seiten("Bruttoleistung der Einheit~gt~'10000'~and~Betriebs-Status~eq~'35'")]
    print("Einheiten > 10 MW:", len(gross))
    wind = seiten("Energieträger~eq~'2497'~and~Betriebs-Status~eq~'35'")
    print("Windeinheiten:", len(wind))
    plz = plz_tabelle()
    res, ohne = [], 0
    for x in gross:
        t = TYP.get(x.get("EnergietraegerName"), "sonst")
        if t == "wind": continue   # Wind weiter unten als Park
        mw = (x.get("Bruttoleistung") or 0) / 1000
        la, lo, g = x.get("Breitengrad"), x.get("Laengengrad"), 1
        if la is None or lo is None:
            c = plz.get(str(x.get("Plz") or "")) or plz.get("K" + str(x.get("Gemeindeschluessel") or "")[:5])
            if not c: ohne += 1; continue
            la, lo, g = round(c[0], 3), round(c[1], 3), 0
        name = x.get("KraftwerkName") or x.get("SolarparkName") or x.get("EinheitName") or ""
        e = {"id": x["MaStRNummer"], "n": name[:60], "t": t, "mw": round(mw, 1), "la": round(la, 4), "lo": round(lo, 4), "bl": x.get("Bundesland"),
             "o": x.get("Ort") or x.get("Gemeinde"), "j": jahr(x.get("InbetriebnahmeDatum")), "b": (x.get("AnlagenbetreiberName") or "")[:60], "g": g}
        if t == "speicher": e["s"] = x.get("StromspeichertechnologieBezeichnung")
        res.append(e)
    parks = {}
    for x in wind:
        la, lo = x.get("Breitengrad"), x.get("Laengengrad"); mw = (x.get("Bruttoleistung") or 0) / 1000
        if la is None or lo is None: continue
        see = "See" in (x.get("WindAnLandOderSeeBezeichnung") or "")
        pn = (x.get("WindparkName") or "").strip()
        k = (pn.lower(), x.get("Bundesland"), see) if pn else ("#" + x["MaStRNummer"], "", see)
        p = parks.setdefault(k, {"n": pn or x.get("EinheitName") or "Windanlage", "mw": 0, "sa": 0, "so": 0, "k": 0, "bl": x.get("Bundesland"), "o": x.get("Ort") or x.get("Gemeinde"), "see": see, "j": None, "b": (x.get("AnlagenbetreiberName") or "")[:60]})
        p["mw"] += mw; p["sa"] += la * mw; p["so"] += lo * mw; p["k"] += 1
        jj = jahr(x.get("InbetriebnahmeDatum")); p["j"] = jj if p["j"] is None or (jj and jj < p["j"]) else p["j"]
    for k, p in parks.items():
        if p["mw"] < 10: continue
        res.append({"id": "WP-" + re.sub(r"\W+", "", k[0])[:30] + "-" + str(len(res)), "n": p["n"][:60], "t": "wind_see" if p["see"] else "wind", "mw": round(p["mw"], 1), "la": round(p["sa"] / p["mw"], 4),
                    "lo": round(p["so"] / p["mw"], 4), "bl": p["bl"], "o": p["o"], "j": p["j"], "b": p["b"], "g": 1, "k": p["k"]})
    if len(res) < 1500:
        print("zu wenig Anlagen:", len(res), "– alter Stand bleibt"); sys.exit(1)
    res.sort(key=lambda e: -e["mw"])
    summe = collections.Counter(); anz = collections.Counter()
    for e in res: summe[e["t"]] += e["mw"]; anz[e["t"]] += 1
    out = {"meta": {"stand": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "anzahl": len(res), "ohne_ort": ohne,
                    "gw_je_typ": {k: round(v / 1000, 1) for k, v in summe.items()}, "anzahl_je_typ": dict(anz),
                    "quellen": [{"name": "Marktstammdatenregister (Bundesnetzagentur)", "lizenz": "dl-de/by-2-0", "hinweis": "Einheiten > 10 MW, in Betrieb; Windparks aus Einheiten summiert"},
                                {"name": "GeoNames Postleitzahlen", "lizenz": "CC BY 4.0", "hinweis": "Lage der Wärmekraftwerke = Mitte von PLZ bzw. Landkreis (g=0), nicht exakt"}]},
           "anlagen": res}
    (ROOT / "data/anlagen.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(res), "Anlagen;", {k: round(v / 1000, 1) for k, v in summe.items()}, "GW; ohne Ort:", ohne)

if __name__ == "__main__": main()
