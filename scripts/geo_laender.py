#!/usr/bin/env python3
"""Einmalig: Bundesländer-Umrisse (BKG VG250, dl-de/by-2-0, © GeoBasis-DE / BKG) holen, vereinfachen, nach data/karte_laender.json.
Aufruf: python scripts/geo_laender.py   (nur bei Bedarf, Umrisse ändern sich praktisch nie)"""
import json, math, sys, urllib.request, pathlib
URL = ("https://sgx.geodatenzentrum.de/wfs_vg250?service=WFS&version=2.0.0&request=GetFeature&typeNames=vg250:vg250_lan"
       "&outputFormat=application/json&srsName=EPSG:4326&propertyName=gen,gf,geom")
TOL = 0.012   # Grad, ca. 1 km
MIN_FLAECHE = 0.004  # kleine Inseln/Splitter (Grad²) weg

def dp(pts, tol):
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop()
        ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy
        md, mi = 0, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if l2 == 0: d = math.hypot(px - ax, py - ay)
            else:
                t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / l2)); d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > md: md, mi = d, i
        if md > tol: keep[mi] = True; st += [(a, mi), (mi, b)]
    return [p for p, k in zip(pts, keep) if k]

def flaeche(r):
    return abs(sum(r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1] for i in range(len(r) - 1))) / 2

d = json.load(urllib.request.urlopen(URL, timeout=120))
out = []
for f in d["features"]:
    p = f["properties"]
    if p.get("gf") != 4: continue   # nur Landfläche
    g = f["geometry"]; polys = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]
    ringe = []
    for poly in polys:
        r = poly[0]
        if flaeche(r) < MIN_FLAECHE: continue
        s = dp(r, TOL)
        if len(s) >= 4: ringe.append([[round(x, 2), round(y, 2)] for x, y in s])
    out.append({"name": p["gen"], "ringe": ringe})
res = {"meta": {"quelle": "BKG VG250 Länder (Geobasisdaten), vereinfacht", "lizenz": "dl-de/by-2-0", "hinweis": "© GeoBasis-DE / BKG"}, "laender": out}
pathlib.Path(__file__).resolve().parent.parent.joinpath("data/karte_laender.json").write_text(json.dumps(res, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print(len(out), "Länder", sum(len(x["ringe"]) for x in out), "Ringe")
