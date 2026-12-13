#!/usr/bin/env python3
"""Glatt-Kieker: Abfahrten der Bahnhöfe an der Pendelstrecke (DB OpenBoards) -> data/bahn-pendel.json.
Schlüssel: Umgebungsvariablen DB_CLIENT_ID, DB_API_KEY (GitHub-Secrets, nie im Browser).
Antwortfelder sind nur teilweise dokumentiert: Der Auszug liest tolerant und legt in 'probe' die Rohform ab."""
import json, os, re, sys, time, urllib.request
from datetime import datetime, timedelta, timezone

UA = "Mozilla/5.0 (glatt-kieker-bahn)"
URL = "https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1/departures"
# EVA je zwei Quellen belegt (Wikidata P954, OSM ref:ibnr, de.wikipedia, bahnhof.de) – 13.12.2026
STATIONEN = [("8011691", "Gransee"), ("8010214", "Löwenberg (Mark)"), ("8013487", "Oranienburg")]
NOW = datetime.now(timezone.utc)
ISO = re.compile(r"^\d{4}-\d\d-\d\dT\d\d:\d\d")


def flat(o, p=""):
    if isinstance(o, dict):
        for k, v in o.items():
            yield from flat(v, f"{p}.{k}" if p else k)
    elif isinstance(o, list):
        for i, v in enumerate(o):
            yield from flat(v, f"{p}[{i}]")
    else:
        yield p, o


def zeit(s):
    try:
        d = datetime.fromisoformat(str(s).replace("Z", "+00:00"))
        return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
    except Exception:
        return None


def explizit(x, soll, ist):
    ps = x.get("platform") or {}
    pp = x.get("platformSchedule") or {}
    tr = x.get("transport") or (x.get("journeyInfo") or {}).get("transportAtStart") or {}
    ds = ((tr.get("direction") or {}).get("stopPlaces") or [{}])[0].get("evaNumber") or ((x.get("journeyInfo") or {}).get("destination") or {}).get("evaNumber")
    return {"cancelled": bool(x.get("cancelled")), "soll": soll, "ist": ist, "gleis": ps.get("name"), "gleis_soll": pp.get("name"),
            "linie": (tr.get("line") or {}).get("name") or tr.get("journeyDescription"), "ziel": ds,
            "msgs": x.get("messages") or []}


def auswerten(x):
    f = list(flat(x))
    soll = zeit(x.get("timeSchedule")) if isinstance(x, dict) and x.get("timeSchedule") else None
    ist = zeit(x.get("time")) if isinstance(x, dict) and x.get("time") else None
    if soll or ist:
        return explizit(x, soll, ist)
    soll = ist = None
    for p, v in f:
        if not (isinstance(v, str) and ISO.match(v)):
            continue
        pl = p.lower()
        t = zeit(v)
        if not t:
            continue
        if re.search(r"plan|schedul|soll|timetable", pl):
            soll = soll or t
        elif re.search(r"prognos|actual|real|estimat|forecast|ist|current|expected|projected", pl):
            ist = ist or t
    gleis = gleis_soll = None
    for p, v in f:
        pl = p.lower()
        if isinstance(v, (str, int)) and re.search(r"platform|gleis|track", pl) and not re.search(r"access|barrier|changed|info|text", pl):
            if re.search(r"plan|schedul|soll", pl):
                gleis_soll = gleis_soll or str(v)
            else:
                gleis = gleis or str(v)
    linie = ziel = None
    for p, v in f:
        pl = p.lower()
        if not isinstance(v, str):
            continue
        if not linie and re.search(r"(line|linie|publiclabel|productname|label)", pl) and not re.search(r"direction|dest|target|text", pl):
            linie = v
        if not ziel and re.search(r"(destination|direction|richtung|target|ziel|headsign)", pl):
            ziel = v
    return {"cancelled": bool(x.get("cancelled")) if isinstance(x, dict) else False, "soll": soll, "ist": ist,
            "gleis": gleis, "gleis_soll": gleis_soll, "linie": linie, "ziel": ziel}


def namen(d):
    m = {}

    def walk(o):
        if isinstance(o, dict):
            ln = o.get("localizedNames")
            if o.get("evaNumber") and isinstance(ln, list) and ln and isinstance(ln[0], dict) and ln[0].get("name"):
                m[str(o["evaNumber"])] = ln[0]["name"]
            elif o.get("evaNumber") and isinstance(o.get("name"), str):
                m[str(o["evaNumber"])] = o["name"]
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(d.get("stopPlaces")); walk(d.get("stations"))
    return m


def meldungen(d):
    """messageID -> Text, nur Betriebsmeldungen (nicht 'attributes' wie Fahrradmitnahme)."""
    m = {}
    src = d.get("messages")
    if not isinstance(src, dict):
        return m
    for kat, lst in src.items():
        if kat == "attributes" or not isinstance(lst, list):
            continue
        for it in lst:
            if isinstance(it, dict) and it.get("messageID") is not None:
                ds = it.get("descriptions") or []
                t = next((x.get("text") for x in ds if isinstance(x, dict) and x.get("language") == "deu"), None) or (ds[0].get("text") if ds and isinstance(ds[0], dict) else None)
                if t:
                    m[str(it["messageID"])] = str(t)[:160]
    return m


def main():
    cid, key = os.environ.get("DB_CLIENT_ID", "").strip(), os.environ.get("DB_API_KEY", "").strip()
    if not (cid and key):
        print("keine Schlüssel", file=sys.stderr)
        sys.exit(1)
    kopf = {"DB-Client-ID": cid, "DB-Api-Key": key, "Content-Type": "application/json", "Accept": "application/json", "User-Agent": UA}
    von = (NOW - timedelta(minutes=15)).strftime("%Y-%m-%dT%H:%M:%SZ")
    bis = (NOW + timedelta(minutes=150)).strftime("%Y-%m-%dT%H:%M:%SZ")
    out, probe, fehler = [], None, []
    for eva, name in STATIONEN:
        body = json.dumps({"stopPlaceOrStation": {"evaNumbers": [eva]}, "timeWindow": {"timeStart": von, "timeEnd": bis},
                           "noCancellations": False, "maxViaStops": 0}).encode()
        try:
            req = urllib.request.Request(URL, data=body, headers=kopf)
            d = json.loads(urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "replace"))
        except Exception as e:  # noqa: BLE001
            fehler.append(f"{name}: {str(e)[:80]}")
            continue
        dep = d.get("departures") or []
        if probe is None and dep:
            probe = {"keys": sorted(d.keys()), "beispiel": dep[:1]}
            for k in ("stations", "stopPlaces", "messages", "meta"):
                v = d.get(k)
                probe[k] = (list(v.items())[:2] if isinstance(v, dict) else (v or [])[:2])
        nm, mm = namen(d), meldungen(d)
        zeilen = []
        for x in dep:
            a = auswerten(x)
            t = a["soll"] or a["ist"]
            ver = round((a["ist"] - a["soll"]).total_seconds() / 60) if a["ist"] and a["soll"] else None
            zeilen.append({"l": a["linie"], "z": nm.get(str(a["ziel"]), a["ziel"]), "soll": a["soll"].isoformat() if a["soll"] else None,
                           "ist": a["ist"].isoformat() if a["ist"] else None, "v": ver, "g": a["gleis"] or a["gleis_soll"],
                           "aus": a["cancelled"], "m": [mm[str(i)] for i in (a.get("msgs") or []) if str(i) in mm][:2], "_t": t.timestamp() if t else 9e12})
        zeilen.sort(key=lambda r: r["_t"])
        for r in zeilen:
            r.pop("_t")
        out.append({"name": name, "eva": eva, "n": len(zeilen), "aus": sum(1 for r in zeilen if r["aus"]),
                    "spaet": sum(1 for r in zeilen if (r["v"] or 0) >= 10), "abf": zeilen[:14],
                    "stoerungen": [str((s.get("headline") or s.get("title") or s.get("text") or ""))[:160] for s in (d.get("disruptionCommunications") or [])][:3]})
        time.sleep(0.2)
    if not out:
        print("; ".join(fehler), file=sys.stderr)
        sys.exit(1)
    res = {"stand": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"), "stationen": out, "fehler": fehler}
    if probe:
        res["probe"] = probe
    os.makedirs("data", exist_ok=True)
    json.dump(res, open("data/bahn-pendel.json", "w"), ensure_ascii=False, separators=(",", ":"), default=str)
    print({s["name"]: (s["n"], s["aus"], s["spaet"]) for s in out}, fehler)


if __name__ == "__main__":
    main()
