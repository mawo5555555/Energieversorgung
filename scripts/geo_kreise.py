#!/usr/bin/env python3
"""Einmalig: Kreisgrenzen der Detailregion (BKG VG250, dl-de/by-2-0, © GeoBasis-DE / BKG) → data/karte_kreise.json."""
import json, math, pathlib, urllib.request, urllib.parse
KREISE = ["Oberhavel", "Ostprignitz-Ruppin", "Havelland", "Barnim", "Uckermark", "Mecklenburgische Seenplatte", "Berlin"]
TOL = 0.0025

def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True; st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop(); ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy; md, mi = 0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            d = math.hypot(px - ax, py - ay) if l2 == 0 else math.hypot(px - ax - max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) * dx, py - ay - max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) * dy)
            if d > md: md, mi = d, i
        if md > tol: keep[mi] = True; st += [(a, mi), (mi, b)]
    return [p for p, k in zip(pts, keep) if k]

cql = "gen IN (" + ",".join("'%s'" % k for k in KREISE) + ") AND gf=4"
url = ("https://sgx.geodatenzentrum.de/wfs_vg250?service=WFS&version=2.0.0&request=GetFeature&typeNames=vg250:vg250_krs&outputFormat=application/json&srsName=EPSG:4326&propertyName=gen,bez,gf,geom&cql_filter=" + urllib.parse.quote(cql))
d = json.load(urllib.request.urlopen(url, timeout=120))
out = []
for f in d["features"]:
    g = f["geometry"]; polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    ringe = [[[round(x, 3), round(y, 3)] for x, y in dp(p[0], TOL)] for p in polys]
    out.append({"name": f["properties"]["gen"], "art": f["properties"].get("bez"), "ringe": ringe})
pathlib.Path(__file__).resolve().parent.parent.joinpath("data/karte_kreise.json").write_text(json.dumps({"meta": {"quelle": "BKG VG250 Kreise, vereinfacht", "lizenz": "dl-de/by-2-0", "hinweis": "© GeoBasis-DE / BKG"}, "kreise": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print([k["name"] for k in out])
