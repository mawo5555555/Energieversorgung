#!/usr/bin/env python3
"""Detailregion Oberhavel + Nachbarkreise: ALLE Windenergieanlagen und PV-Anlagen ab 100 kW (MaStR, dl-de/by-2-0) → data/anlagen_region.json.
Kleinere PV-Anlagen (meist Dach) werden nur gezählt. Monatlich im Workflow anlagen.yml."""
import json, pathlib, sys, datetime, re, time, urllib.request, urllib.parse
ROOT = pathlib.Path(__file__).resolve().parent.parent
B = "https://www.marktstammdatenregister.de/MaStR/Einheit/EinheitJson/GetErweiterteOeffentlicheEinheitStromerzeugung"
KREISE = ["Oberhavel", "Ostprignitz-Ruppin", "Havelland", "Barnim", "Uckermark", "Mecklenburgische Seenplatte", "Berlin"]
UA = {"User-Agent": "energie-brandenburg-app/1.5 (Open-Data-Abruf)"}

def holen(filter_, size=5000, nur_zahl=False):
    out, p = [], 1
    while True:
        q = urllib.parse.urlencode({"sort": "", "page": p, "pageSize": size, "filter": filter_})
        for i in range(4):
            try:
                d = json.loads(urllib.request.urlopen(urllib.request.Request(B + "?" + q, headers=UA), timeout=120).read()); break
            except Exception:
                if i == 3: raise
                time.sleep(5 * (i + 1))
        out += d.get("Data", [])
        if nur_zahl: return out, d.get("Total", 0)
        if len(out) >= d.get("Total", 0) or not d.get("Data"): return out, d.get("Total", 0)
        p += 1

def jahr(s):
    m = re.search(r"-?\d+", s or "")
    try: return datetime.datetime.fromtimestamp(int(m.group()) / 1000, datetime.timezone.utc).year if m else None
    except Exception: return None

def main():
    bet, anl, klein = {}, [], {}
    def b_idx(n):
        n = (n or "")[:50]
        return bet.setdefault(n, len(bet))
    for lk in KREISE:
        f = f"Landkreis~eq~'{lk}'~and~Betriebs-Status~eq~'35'~and~Energieträger~eq~'%s'"
        wind, _ = holen(f % "2497")
        for x in wind:
            if x.get("Breitengrad") is None: continue
            anl.append({"i": x["MaStRNummer"][-8:], "t": "w", "lk": lk, "la": round(x["Breitengrad"], 5), "lo": round(x["Laengengrad"], 5), "kw": round(x.get("Bruttoleistung") or 0),
                        "n": (x.get("WindparkName") or x.get("EinheitName") or "")[:40], "b": b_idx(x.get("AnlagenbetreiberName")), "j": jahr(x.get("InbetriebnahmeDatum")), "g": x.get("Gemeinde"),
                        "h": (x.get("HerstellerWindenergieanlageBezeichnung") or "")[:28], "ty": (x.get("Typenbezeichnung") or "")[:24], "nh": x.get("NabenhoeheWindenergieanlage"), "rd": x.get("RotordurchmesserWindenergieanlage"),
                        "see": 0})
        pv, _ = holen(f % "2495" + "~and~Bruttoleistung der Einheit~gt~'100'")
        for x in pv:
            if x.get("Breitengrad") is None: continue
            anl.append({"i": x["MaStRNummer"][-8:], "t": "p", "lk": lk, "la": round(x["Breitengrad"], 5), "lo": round(x["Laengengrad"], 5), "kw": round(x.get("Bruttoleistung") or 0),
                        "n": (x.get("SolarparkName") or x.get("EinheitName") or "")[:40], "b": b_idx(x.get("AnlagenbetreiberName")), "j": jahr(x.get("InbetriebnahmeDatum")), "g": x.get("Gemeinde"),
                        "art": (x.get("ArtDerSolaranlageBezeichnung") or "")[:24], "ma": x.get("AnzahlSolarModule"), "au": (x.get("HauptausrichtungSolarModuleBezeichnung") or "")[:12], "fl": x.get("InAnspruchgenommeneFlaeche")})
        _, n_klein = holen(f % "2495" + "~and~Bruttoleistung der Einheit~lt~'100.0001'", size=1, nur_zahl=True)
        klein[lk] = n_klein - 0  # grobe Zahl aller PV-Einheiten bis 100 kW (inkl. exakt 100)
        print(lk, "Wind+PV:", sum(1 for a in anl if a["lk"] == lk), "kleine PV (Zahl):", n_klein)
    if len(anl) < 800: print("zu wenig:", len(anl)); sys.exit(1)
    for a in anl:
        for k in [k for k, v in a.items() if v in (None, "")]: del a[k]
    out = {"meta": {"stand": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "kreise": KREISE, "anzahl": len(anl),
                    "wind": sum(1 for a in anl if a["t"] == "w"), "pv": sum(1 for a in anl if a["t"] == "p"), "pv_klein_zahl": klein,
                    "quellen": [{"name": "Marktstammdatenregister (Bundesnetzagentur)", "lizenz": "dl-de/by-2-0", "hinweis": "alle Windenergieanlagen mit Koordinaten, PV ab 100 kW; kleinere PV nur gezählt"}]},
           "betreiber": [k for k, _ in sorted(bet.items(), key=lambda kv: kv[1])], "anlagen": anl}
    (ROOT / "data/anlagen_region.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(len(anl), "Anlagen")
if __name__ == "__main__": main()
