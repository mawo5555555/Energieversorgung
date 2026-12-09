"""Vorausschau der deutschen Gasspeicher bis zum Winterende.

Grundidee: Die Entnahme aus den Speichern hängt von der Kälte ab (Heizgradtage). Der Zusammenhang wird aus den
Winterdaten seit 2018 geschätzt. Die Entnahme ist nach oben begrenzt (Ausspeicherleistung), und diese Grenze kann bei
niedrigem Füllstand sinken. Dafür gibt es zwei Varianten:
  konstant   Grenze bleibt auf dem höchsten beobachteten Niveau
  faellt     Grenze sinkt linear von 40 % Füllstand bis 10 % auf den Wert, der bei 10-20 % Füllstand höchstens beobachtet wurde
Die zweite Variante ist eine Annahme, die sich an Beobachtungen anlehnt, aber nicht aus ihnen bewiesen werden kann.
Reine Standardbibliothek.
"""
import json
import math
import os
from datetime import date, datetime, timedelta

# Ab 1.12. (bis Ende März) gilt das Netto-Modell, davor das bisherige Modell (Rückrechnung: nur ab Dezember belegt besser).
SIGMA_NEU, SIGMA_ALT = 0.10, 0.13  # Modellfehler in Prozentpunkten je Tag Horizont (Rückrechnung mit AGSI-Historie 2018-2026: Trefferquote P10-P90 88 %)


# Grenzen der Selbstkorrektur (scripts/pruefschleife.py schreibt data/kalibrierung.json)
SIGMA_GRENZEN, FAKTOR_GRENZEN = (0.08, 0.16), (0.90, 1.10)
KALIBRIERUNG = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "kalibrierung.json")


def lade_kalibrierung(pfad=None):
    """Liest die Selbstkorrektur. Fehlt die Datei oder ist ein Wert unbrauchbar, gilt der eingebaute Wert."""
    aus = {"sigma_neu": SIGMA_NEU, "sigma_alt": SIGMA_ALT, "faktor": 1.0}
    grenzen = {"sigma_neu": SIGMA_GRENZEN, "sigma_alt": SIGMA_GRENZEN, "faktor": FAKTOR_GRENZEN}
    try:
        with open(pfad or KALIBRIERUNG, encoding="utf-8") as f:
            d = json.load(f)
        if not isinstance(d, dict):
            d = {}
    except Exception:  # noqa: BLE001
        d = {}
    for k, (unten, oben) in grenzen.items():
        v = d.get(k)
        if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v):
            aus[k] = max(unten, min(oben, float(v)))
    for k in ("pruefungen", "protokoll"):
        aus[k] = d[k] if isinstance(d.get(k), list) else []
    for k in ("naechste_pruefung", "faktor_seit", "sigma_seit"):
        aus[k] = d[k] if isinstance(d.get(k), str) else None
    return aus


def mit_faktor(fit, bedarf):
    """Korrekturfaktor der Entnahme; Netto-Einspeicherung (negativer Bedarf) bleibt unverändert."""
    return bedarf * fit.get("faktor", 1.0) if bedarf > 0 else bedarf


def d2s(d):
    return d.isoformat()


def s2d(s):
    return datetime.strptime(s, "%Y-%m-%d").date()


def hdd(t, basis):
    return max(0.0, basis - t)


def fit_entnahme(hist, temp, basis=15.0):
    """Entnahme (GWh/Tag) ~ a + b * Heizgradtage, Heizperiode (Nov-Mär), Füllstand 35-95 %."""
    xs, ys = [], []
    for t, r in hist.items():
        m = int(t[5:7])
        if (m >= 11 or m <= 3) and 35 <= r["full"] <= 95 and t in temp:
            xs.append(hdd(temp[t], basis))
            ys.append(r["w"])
    n = len(xs)
    if n < 100:
        raise ValueError("zu wenig Daten für die Schätzung")
    mx, my = sum(xs) / n, sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    b = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / sxx
    a = my - b * mx
    ss_res = sum((y - (a + b * x)) ** 2 for x, y in zip(xs, ys))
    ss_tot = sum((y - my) ** 2 for y in ys)
    return {"a": a, "b": b, "r2": 1 - ss_res / ss_tot, "n": n}


def ols(X, y):
    """Kleinste Quadrate für wenige Merkmale (Spalte 0 ist die Konstante). Gibt Koeffizienten und R² zurück."""
    k = len(X[0])
    A = [[sum(r[i] * r[j] for r in X) for j in range(k)] for i in range(k)]
    b = [sum(r[i] * yy for r, yy in zip(X, y)) for i in range(k)]
    for i in range(k):
        piv = max(range(i, k), key=lambda r: abs(A[r][i]))
        A[i], A[piv] = A[piv], A[i]
        b[i], b[piv] = b[piv], b[i]
        d = A[i][i]
        if abs(d) < 1e-12:
            raise ValueError("Merkmale nicht unabhängig")
        for j in range(i + 1, k):
            fct = A[j][i] / d
            for c in range(i, k):
                A[j][c] -= fct * A[i][c]
            b[j] -= fct * b[i]
    coef = [0.0] * k
    for i in range(k - 1, -1, -1):
        coef[i] = (b[i] - sum(A[i][j] * coef[j] for j in range(i + 1, k))) / A[i][i]
    my = sum(y) / len(y)
    ss_tot = sum((yy - my) ** 2 for yy in y)
    ss_res = sum((yy - sum(c * v for c, v in zip(coef, r))) ** 2 for r, yy in zip(X, y))
    return coef, (1 - ss_res / ss_tot) if ss_tot else 0.0


def ols_se(X, y):
    """Kleinste Quadrate mit Standardfehlern: (Koeffizienten, Standardfehler, R²)."""
    k = len(X[0])
    A = [[sum(r[i] * r[j] for r in X) for j in range(k)] for i in range(k)]
    # Inverse per Gauß-Jordan
    inv = [[1.0 if i == j else 0.0 for j in range(k)] for i in range(k)]
    M = [row[:] + inv[i] for i, row in enumerate(A)]
    for i in range(k):
        piv = max(range(i, k), key=lambda r: abs(M[r][i]))
        M[i], M[piv] = M[piv], M[i]
        d = M[i][i]
        if abs(d) < 1e-12:
            raise ValueError("Merkmale nicht unabhängig")
        M[i] = [v / d for v in M[i]]
        for r in range(k):
            if r != i:
                f = M[r][i]
                M[r] = [a_ - f * b_ for a_, b_ in zip(M[r], M[i])]
    inv = [row[k:] for row in M]
    b = [sum(r[i] * yy for r, yy in zip(X, y)) for i in range(k)]
    coef = [sum(inv[i][j] * b[j] for j in range(k)) for i in range(k)]
    res = [yy - sum(c * v for c, v in zip(coef, r)) for r, yy in zip(X, y)]
    n = len(y)
    sigma2 = sum(e * e for e in res) / max(1, n - k)
    se = [(sigma2 * inv[i][i]) ** 0.5 for i in range(k)]
    my = sum(y) / n
    ss_tot = sum((yy - my) ** 2 for yy in y)
    return coef, se, (1 - sum(e * e for e in res) / ss_tot) if ss_tot else 0.0


def verstromung_fit(gas_mwh, temp, wind, basis, eta):
    """Gas-Stromerzeugung (GWh Strom/Tag) ~ Heizgradtage + Wind + Strahlung, Heizperiode Okt-Mär."""
    X, y = [], []
    for t, mwh in gas_mwh.items():
        m = int(t[5:7])
        if (m >= 10 or m <= 3) and t in temp and t in wind:
            X.append([1.0, hdd(temp[t], basis), wind[t][0], wind[t][1]])
            y.append(mwh / 1000.0)
    if len(y) < 300:
        raise ValueError("zu wenig Daten für die Verstromung")
    coef, r2 = ols(X, y)
    return {"a": coef[0], "b_hdd": coef[1], "c_wind": coef[2], "d_rad": coef[3], "r2": r2, "n": len(y), "eta": eta}


def gas_fuer_strom(fv, T, wind, rad, basis):
    """Erdgas-Einsatz der Kraftwerke (GWh/Tag) aus Wetter."""
    el = max(0.0, fv["a"] + fv["b_hdd"] * hdd(T, basis) + fv["c_wind"] * wind + fv["d_rad"] * rad)
    return el / fv["eta"]


def fit_entnahme_mit_strom(hist, temp, gas_mwh, eta, basis=15.0):
    """Entnahme ~ Heizgradtage + Erdgas-Einsatz der Kraftwerke (beobachtet), Heizperiode, Füllstand 35-95 %."""
    X, y = [], []
    for t, r in hist.items():
        m = int(t[5:7])
        if (m >= 11 or m <= 3) and 35 <= r["full"] <= 95 and t in temp and t in gas_mwh:
            X.append([1.0, hdd(temp[t], basis), gas_mwh[t] / 1000.0 / eta])
            y.append(r["w"])
    if len(y) < 100:
        raise ValueError("zu wenig Daten")
    coef, r2 = ols(X, y)
    return {"a": coef[0], "b": coef[1], "e": coef[2], "r2": r2, "n": len(y)}


def ostern(jahr):
    a = jahr % 19
    b, c = divmod(jahr, 100)
    d, e = divmod(b, 4)
    f = (b + 8) // 25
    g = (b - f + 1) // 3
    h = (19 * a + b - d - g + 15) % 30
    i, k = divmod(c, 4)
    l = (32 + 2 * e + 2 * i - h - k) % 7
    m = (a + 11 * h + 22 * l) // 451
    monat, tag = divmod(h + l - 7 * m + 114, 31)
    return date(jahr, monat, tag + 1)


def kalender(d):
    """(Samstag, Sonntag, Feiertag) als 0/1; Feiertag 0,5 für den 24./31.12. und die Tage zwischen den Jahren."""
    sat, sun = (1.0 if d.weekday() == 5 else 0.0), (1.0 if d.weekday() == 6 else 0.0)
    o = ostern(d.year)
    fest = {date(d.year, 1, 1), date(d.year, 5, 1), date(d.year, 10, 3), date(d.year, 12, 25), date(d.year, 12, 26),
            o - timedelta(days=2), o + timedelta(days=1), o + timedelta(days=39), o + timedelta(days=50)}
    hol = 1.0 if d in fest else 0.0
    if hol == 0.0 and ((d.month == 12 and d.day in (24, 27, 28, 29, 30, 31)) or (d.month == 1 and d.day in (2, 3))):
        hol = 0.5
    return sat, sun, hol


def wols(X, y, w):
    """Gewichtete kleinste Quadrate: gibt Koeffizienten zurück und R² (ungewichtet)."""
    Xw = [[v * (wi ** 0.5) for v in r] for r, wi in zip(X, w)]
    yw = [yy * (wi ** 0.5) for yy, wi in zip(y, w)]
    coef, _ = ols(Xw, yw)
    my = sum(y) / len(y)
    ss_tot = sum((yy - my) ** 2 for yy in y)
    ss_res = sum((yy - sum(c * v for c, v in zip(coef, r))) ** 2 for r, yy in zip(X, y))
    return coef, (1 - ss_res / ss_tot) if ss_tot else 0.0


def mean_hdd_lag(temp_fn, d, basis):
    v = [hdd(temp_fn(d - timedelta(days=k)), basis) for k in (1, 2)]
    return sum(v) / 2.0


def winterjahr(d):
    """Jahr, in dem der Winter beginnt (Juli bis Juni)."""
    return d.year if d.month >= 7 else d.year - 1


def hochwinter(d):
    """Glocke um Mitte Januar (Tag 76 seit 1.11., Breite 25 Tage): im Hochwinter wird mehr entnommen, als Kälte und Kalender erklären."""
    return math.exp(-(((d - date(winterjahr(d), 11, 1)).days - 76) / 25.0) ** 2)


def neues_modell_aktiv(tag):
    """Datumsumschaltung: Netto-Modell für Stichtage vom 1.12. bis 31.3."""
    return tag.month in (12, 1, 2, 3)


def fit_netto(hist, temp, wind, gas_mwh, eta, basis):
    """Netto-Abfluss (Entnahme minus Einspeicherung) ~ Kälte + Nachwirkung + Wind + Gaskraftwerke + Kalender + Hochwinter.

    Nov-Mär, alle Füllstände, alle Winter gleich gewichtet, nicht bei 0 abgeschnitten.
    """
    X, y = [], []
    for t, r in hist.items():
        m = int(t[5:7])
        if not ((m >= 11 or m <= 3) and t in temp and t in wind and t in gas_mwh):
            continue
        d = s2d(t)
        t1, t2 = d2s(d - timedelta(days=1)), d2s(d - timedelta(days=2))
        if t1 not in temp or t2 not in temp:
            continue
        sat, sun, hol = kalender(d)
        lag = (hdd(temp[t1], basis) + hdd(temp[t2], basis)) / 2.0
        X.append([1.0, hdd(temp[t], basis), lag, wind[t][0], gas_mwh[t] / 1000.0 / eta, sat, sun, hol, hochwinter(d)])
        y.append(r["w"] - r["i"])
    if len(y) < 150:
        raise ValueError("zu wenig Daten")
    coef, r2 = ols(X, y)
    return {"a": coef[0], "b": coef[1], "lag": coef[2], "wind": coef[3], "e": coef[4], "sat": coef[5], "sun": coef[6], "hol": coef[7], "jan": coef[8],
            "ttf": None, "r2": r2, "n": len(y), "netto": True}


def nachfuehrung(hist, start_tag, pred_fn, tage, faktor, mindestens, netto):
    """Mittlere Abweichung Ist minus Modell der letzten Tage, mit Faktor gedämpft. Gibt (Wert, Anzahl Tage) zurück."""
    res = []
    for k in range(0, tage):
        dd = start_tag - timedelta(days=k)
        sd = d2s(dd)
        if sd in hist:
            p = pred_fn(dd)
            if p is None:
                continue
            ist = hist[sd]["w"] - (hist[sd]["i"] if netto else 0.0)
            res.append(ist - (p if netto else max(0.0, p)))
    if len(res) >= mindestens:
        return faktor * sum(res) / len(res), len(res)
    return 0.0, 0


def fit_strom_voll(gas_mwh, temp, wind, kohle, preis, basis, eta):
    """Gas-Stromerzeugung (GWh Strom/Tag) ~ Kälte + Wind + Sonne + Kohlestrom + Strompreis + Kalender, Heizperiode Okt-Mär."""
    X, y = [], []
    for t, mwh in gas_mwh.items():
        m = int(t[5:7])
        if (m >= 10 or m <= 3) and t in temp and t in wind and (kohle is None or t in kohle) and (preis is None or t in preis):
            sat, sun, hol = kalender(s2d(t))
            row = [1.0, hdd(temp[t], basis), wind[t][0], wind[t][1], sat, sun, hol]
            if kohle is not None:
                row.append(kohle[t] / 1000.0)
            if preis is not None:
                row.append(preis[t])
            X.append(row)
            y.append(mwh / 1000.0)
    if len(y) < 300:
        raise ValueError("zu wenig Daten für die Verstromung")
    coef, r2 = ols(X, y)
    fv = {"a": coef[0], "b_hdd": coef[1], "c_wind": coef[2], "d_rad": coef[3], "sat": coef[4], "sun": coef[5], "hol": coef[6], "r2": r2, "n": len(y), "eta": eta,
          "k_kohle": None, "k_preis": None}
    i = 7
    if kohle is not None:
        fv["k_kohle"] = coef[i]
        i += 1
    if preis is not None:
        fv["k_preis"] = coef[i]
    return fv


def gas_strom_voll(fv, T, wind, rad, kohle_el, preis, d, basis):
    sat, sun, hol = kalender(d)
    el = fv["a"] + fv["b_hdd"] * hdd(T, basis) + fv["c_wind"] * wind + fv["d_rad"] * rad + fv["sat"] * sat + fv["sun"] * sun + fv["hol"] * hol
    if fv["k_kohle"] is not None and kohle_el is not None:
        el += fv["k_kohle"] * kohle_el
    if fv["k_preis"] is not None and preis is not None:
        el += fv["k_preis"] * preis
    return max(0.0, el) / fv["eta"]


def fit_entnahme_voll(hist, temp, wind, gas_mwh, ttf, eta, basis, winter_jetzt):
    """Entnahme ~ Kälte + Kältenachwirkung + Wind + Gaskraftwerke + Kalender + Gaspreis, gewichtet nach Aktualität.

    winter_jetzt: Startjahr des laufenden Winters. Gewicht 0,7 je Winter zurück (ein ganzer Winter zählt gleich).
    """
    X, y, w = [], [], []
    for t, r in hist.items():
        m = int(t[5:7])
        if not ((m >= 11 or m <= 3) and 35 <= r["full"] <= 95 and t in temp and t in wind and t in gas_mwh):
            continue
        d = s2d(t)
        t1, t2 = d2s(d - timedelta(days=1)), d2s(d - timedelta(days=2))
        if t1 not in temp or t2 not in temp:
            continue
        sat, sun, hol = kalender(d)
        lag = (hdd(temp[t1], basis) + hdd(temp[t2], basis)) / 2.0
        row = [1.0, hdd(temp[t], basis), lag, wind[t][0], gas_mwh[t] / 1000.0 / eta, sat, sun, hol]
        if ttf is not None:
            vals = [ttf[d2s(d - timedelta(days=k))] for k in range(1, 31) if d2s(d - timedelta(days=k)) in ttf]
            if len(vals) < 20:
                continue
            row.append(sum(vals) / len(vals))
        X.append(row)
        y.append(r["w"])
        w.append(0.7 ** max(0, winter_jetzt - winterjahr(d)))
    if len(y) < 150:
        raise ValueError("zu wenig Daten")
    coef, r2 = wols(X, y, w)
    out = {"a": coef[0], "b": coef[1], "lag": coef[2], "wind": coef[3], "e": coef[4], "sat": coef[5], "sun": coef[6], "hol": coef[7], "ttf": coef[8] if ttf is not None else None, "r2": r2, "n": len(y)}
    return out


def cap_hoch(hist):
    w = sorted(r["w"] for r in hist.values() if r["full"] >= 30)
    return w[int(0.995 * (len(w) - 1))]


def cap_tief(hist):
    w = []
    for t, r in hist.items():
        m = int(t[5:7])
        if 10 <= r["full"] < 20 and (m >= 10 or m <= 3):
            w.append(r["w"])
    return max(w) if w else None


def cap_fn(variante, hoch, tief):
    def cap(f):
        if variante == "konstant" or tief is None:
            return hoch
        if f >= 40:
            return hoch
        if f >= 10:
            return tief + (hoch - tief) * (f - 10) / 30.0
        return tief * max(0.0, f) / 10.0
    return cap


def klima(temp, jahr_bis):
    """Normale Tagestemperatur je Kalendertag (±3 Tage geglättet) aus den Jahren bis jahr_bis."""
    by = {}
    for t, v in temp.items():
        by.setdefault(t[5:], []).append((int(t[:4]), v))
    normal = {}
    for md in by:
        vals = []
        for off in range(-3, 4):
            ref = datetime.strptime("2000-" + md, "%Y-%m-%d").date() + timedelta(days=off)
            key = f"{ref.month:02d}-{ref.day:02d}"
            vals += [v for (y, v) in by.get(key, []) if y <= jahr_bis]
        if vals:
            normal[md] = sum(vals) / len(vals)
    return normal


def winter_abweichungen(temp):
    """Mitteltemperatur je Winter (Nov-Mär); liefert (Mittel, kältester, wärmster) für die Szenarien."""
    saison = {}
    for t, v in temp.items():
        y, m = int(t[:4]), int(t[5:7])
        if m >= 11:
            saison.setdefault(y, []).append(v)
        elif m <= 3:
            saison.setdefault(y - 1, []).append(v)
    mittel = {y: sum(v) / len(v) for y, v in saison.items() if len(v) > 120}
    alle = sum(mittel.values()) / len(mittel)
    return alle, min(mittel.values()) - alle, max(mittel.values()) - alle, mittel


def simuliere(start, stock, kap, i_tag, tmap, bis, fit, cap, basis=15.0, extra=0.0, extra_fn=None):
    """Tagesweise Simulation. tmap(datum) -> Temperatur. extra = zusätzlicher Entnahmebedarf je Tag (GWh), z. B. bei Importausfall.

    Fehlmenge = Bedarf, den die Speicher nicht liefern können (wegen Leistungsgrenze oder weil sie leer sind).
    fit["netto"] = True: Das Modell liefert den Netto-Abfluss. Negative Werte sind Netto-Einspeicherung, i_tag ist dann nur
    eine zusätzliche Einspeicherung (sonst 0).
    """
    netto = bool(fit.get("netto"))
    verlauf, ungedeckt, engpass = [], 0.0, 0
    erreicht = {}
    erster_engpass = None
    fehl_summe, fehl_tage, fehl_erster, fehl_spitze = 0.0, 0, None, 0.0
    d = start
    while d <= bis:
        f = stock / kap * 100
        einsp = 0.0
        if netto:
            bedarf = mit_faktor(fit, fit["a"] + fit["b"] * hdd(tmap(d), basis) + (extra_fn(d) if extra_fn else 0.0)) + extra
            if bedarf < 0.0:
                einsp, bedarf = -bedarf, 0.0
        else:
            bedarf = max(0.0, mit_faktor(fit, max(0.0, fit["a"] + fit["b"] * hdd(tmap(d), basis) + (extra_fn(d) if extra_fn else 0.0))) + extra)
        c = cap(f)
        w = min(bedarf, c)
        if bedarf > c + 1e-9:
            engpass += 1
            if erster_engpass is None:
                erster_engpass = d2s(d)
            ungedeckt += (bedarf - c) / 1000.0
        zu = (i_tag + einsp) if f < 99.5 else 0.0
        verfuegbar = stock * 1000.0 + zu
        w_eff = min(w, verfuegbar)
        fehl = bedarf - w_eff
        if fehl > 1.0:
            fehl_summe += fehl / 1000.0
            fehl_tage += 1
            fehl_spitze = max(fehl_spitze, fehl)
            if fehl_erster is None:
                fehl_erster = d2s(d)
        stock = min(kap, max(0.0, stock + (zu - w_eff) / 1000.0))
        f2 = stock / kap * 100
        verlauf.append([d2s(d), round(f2, 1)])
        for marke in (30, 20, 10):
            if marke not in erreicht and f2 < marke:
                erreicht[marke] = d2s(d)
        if "leer" not in erreicht and stock <= 0.001:
            erreicht["leer"] = d2s(d)
        d += timedelta(days=1)
    return {"verlauf": verlauf, "erreicht": erreicht, "engpass_tage": engpass, "ungedeckt_twh": round(ungedeckt, 2), "erster_engpass": erster_engpass,
            "fehl_twh": round(fehl_summe, 2), "fehl_tage": fehl_tage, "fehl_erster": fehl_erster, "fehl_spitze_gwh": round(fehl_spitze)}


def wert_am(verlauf, tag):
    for t, v in verlauf:
        if t == tag:
            return v
    return None


def rueckrechnung(hist, temp, fit, cap, basis=15.0, extra_fn=None):
    """Prüft das Modell an vergangenen Wintern: Start 12.11. mit tatsächlicher Lage, echte Temperaturen, Ergebnis am 1.2. und 31.3."""
    out = []
    for y in range(2018, datetime.utcnow().year):
        start = date(y, 11, 12)
        t0 = d2s(start - timedelta(days=1))
        if t0 not in hist:
            continue
        r = hist[t0]
        letzte = [hist[d2s(start - timedelta(days=k))]["i"] for k in range(1, 8) if d2s(start - timedelta(days=k)) in hist]
        i_tag = sum(letzte) / len(letzte) if letzte else 0.0
        if fit.get("netto"):
            i_tag = 0.0
        sim = simuliere(start, r["twh"], r["kap"], i_tag, lambda d: temp.get(d2s(d), 5.0), date(y + 1, 3, 31), fit, cap, basis, 0.0, extra_fn)
        feb, mrz = d2s(date(y + 1, 2, 1)), d2s(date(y + 1, 3, 31))
        if feb in hist and mrz in hist:
            out.append({"winter": f"{y}/{str(y + 1)[2:]}", "start_prozent": round(r["full"], 1),
                        "ist_1_feb": round(hist[feb]["full"], 1), "modell_1_feb": wert_am(sim["verlauf"], feb),
                        "ist_31_maerz": round(hist[mrz]["full"], 1), "modell_31_maerz": wert_am(sim["verlauf"], mrz)})
    for o in out:
        o["fehler_1_feb"] = round(o["modell_1_feb"] - o["ist_1_feb"], 1)
        o["fehler_31_maerz"] = round(o["modell_31_maerz"] - o["ist_31_maerz"], 1)
    return out


def rueckrechnung_lowo(hist, temp, strom, basis=15.0, netto=True, stichtage=((11, 1), (12, 1), (1, 1), (2, 1)), horizonte=(7, 14, 30, 60, 90), faktor=1.0):
    """Ehrliche Rückrechnung: je Winter wird das Modell ohne diesen Winter angepasst (auch Klima und Leistungsgrenze).

    Stichtage 1.11., 1.12., 1.1., 1.2.; Fehler nach 7 bis 90 Tagen und am 1.4. in Prozentpunkten, einmal mit den echten
    Temperaturen ("echt") und einmal mit 14 Tagen echtem Wetter und danach Klima ("vorhersage14", nahe am Betrieb).
    netto=True prüft das Netto-Modell (ab 1.12. im Einsatz), netto=False das bisherige Modell.
    """
    eta = strom.get("eta", 0.5)
    wind, gas = strom["wind"], strom["gas_mwh"]
    wj = {t: winterjahr(s2d(t)) for t in set(hist) | set(temp) | set(gas) | set(wind)}
    letzter = min(max(hist), max(temp), max(wind))
    fehler = {"echt": {}, "vorhersage14": {}}
    je_stichtag = {}
    winter_n = set()
    for W in sorted({wj[t] for t in hist}):
        tr = {t: r for t, r in hist.items() if wj[t] != W}
        try:
            fv = fit_strom_voll({t: v for t, v in gas.items() if wj[t] != W}, temp, wind, None, None, basis, eta)
            f2 = fit_netto(tr, temp, wind, gas, eta, basis) if netto else fit_entnahme_voll(tr, temp, wind, gas, None, eta, basis, W)
            cap = cap_fn("konstant", cap_hoch(tr), None)
        except (ValueError, IndexError):
            continue
        normal = klima({t: v for t, v in temp.items() if wj[t] != W}, 9999)
        wclim = klima({t: v[0] for t, v in wind.items() if wj[t] != W}, 9999)
        rclim = klima({t: v[1] for t, v in wind.items() if wj[t] != W}, 9999)
        fit = {"a": f2["a"], "b": f2["b"], "faktor": faktor}
        if netto:
            fit["netto"] = True
        for mo, ta in stichtage:
            S = date(W if mo >= 7 else W + 1, mo, ta)
            s0 = d2s(S - timedelta(days=1))
            if s0 not in hist or d2s(S - timedelta(days=8)) not in hist or d2s(S + timedelta(days=6)) > letzter:
                continue
            ziel = date(W + 1, 4, 1)
            bis = min(ziel, s2d(letzter))
            r = hist[s0]
            for modus in ("echt", "vorhersage14"):
                def bekannt(d, modus=modus, S=S):
                    return d2s(d) in temp and d2s(d) in wind and (modus == "echt" or (d - S).days < 14)

                def tm(d, bekannt=bekannt):
                    return temp[d2s(d)] if bekannt(d) else normal.get(d2s(d)[5:], 5.0)

                def wf(d, bekannt=bekannt):
                    sd = d2s(d)
                    return (wind[sd][0], wind[sd][1]) if bekannt(d) else (wclim.get(sd[5:], 12.0), rclim.get(sd[5:], 3.0))

                def rest(d, tm=tm, wf=wf):
                    w_, r_ = wf(d)
                    sat, sun, hol = kalender(d)
                    z = f2["e"] * gas_strom_voll(fv, tm(d), w_, r_, None, None, d, basis) + f2["lag"] * mean_hdd_lag(tm, d, basis) + f2["wind"] * w_
                    z += f2["sat"] * sat + f2["sun"] * sun + f2["hol"] * hol
                    if f2.get("jan"):
                        z += f2["jan"] * hochwinter(d)
                    return z
                nt, nf, nm = (14, 0.5, 4) if netto else (7, 1.0, 4)
                nach, _ = nachfuehrung(hist, S - timedelta(days=1), lambda dd, tm=tm, rest=rest: mit_faktor(fit, fit["a"] + fit["b"] * hdd(tm(dd), basis) + rest(dd)), nt, nf, nm, netto)
                i7 = 0.0
                if not netto:
                    l7 = [hist[d2s(S - timedelta(days=k))]["i"] for k in range(1, 8) if d2s(S - timedelta(days=k)) in hist]
                    i7 = sum(l7) / len(l7) if l7 else 0.0
                sim = simuliere(S, r["twh"], r["kap"], i7, tm, bis, fit, cap, basis, 0.0,
                                lambda d, S=S, nach=nach, rest=rest: rest(d) + nach * max(0.0, 1.0 - (d - S).days / 28.0))
                pfad = dict(sim["verlauf"])
                for h in horizonte:
                    dd = d2s(S + timedelta(days=h - 1))
                    if dd in hist and dd in pfad:
                        fehler[modus].setdefault(str(h), []).append(pfad[dd] - hist[dd]["full"])
                zs = d2s(ziel)
                if zs in hist and zs in pfad:
                    e_ = pfad[zs] - hist[zs]["full"]
                    fehler[modus].setdefault("1_april", []).append(e_)
                    if modus == "vorhersage14":
                        je_stichtag.setdefault(f"{ta}.{mo}.", []).append(e_)
                    winter_n.add(W)

    def kenn(v):
        return {"mae": round(sum(abs(x) for x in v) / len(v), 2), "bias": round(sum(v) / len(v), 2), "n": len(v)}
    return {"modell": "netto" if netto else "alt", "einheit": "Prozentpunkte Füllstand, Vorhersage minus Ist",
            "echt": {k: kenn(v) for k, v in fehler["echt"].items()}, "vorhersage14": {k: kenn(v) for k, v in fehler["vorhersage14"].items()},
            "1_april_je_stichtag": {k: kenn(v) for k, v in je_stichtag.items()}, "winter": len(winter_n)}


def mindest_einspeicherung(start, stock, kap, tmap, bis, fit, cap, basis, metrik, ziel, i_max=4000.0, extra_fn=None):
    """Kleinste konstante Einspeicherung (GWh/Tag), bei der metrik(sim) >= ziel gilt. 0 = schon ohne Mehr erreicht, None = nicht erreichbar."""
    def ok(i):
        return metrik(simuliere(start, stock, kap, i, tmap, bis, fit, cap, basis, 0.0, extra_fn)) >= ziel
    if ok(0.0):
        return 0.0
    if not ok(i_max):
        return None
    lo, hi = 0.0, i_max
    for _ in range(30):
        mid = (lo + hi) / 2
        if ok(mid):
            hi = mid
        else:
            lo = mid
    return hi


def einspeicher_historie(hist, temp, laenge):
    """Winter 12.11.-31.3. je Jahr: Temperatur, mittlere Entnahme und Einspeicherung; dazu Rekorde der Einspeicherung."""
    winter = []
    for y in range(2018, 2026):
        tage = [d2s(date(y, 11, 12) + timedelta(days=k)) for k in range((date(y + 1, 3, 31) - date(y, 11, 12)).days + 1)]
        tage = [t for t in tage if t in hist]
        if len(tage) < 120:
            continue
        ts = [temp[t] for t in tage if t in temp]
        winter.append({"winter": f"{y}/{str(y + 1)[2:]}", "temp_c": round(sum(ts) / len(ts), 1) if ts else None,
                       "entnahme_gwh": round(sum(hist[t]["w"] for t in tage) / len(tage)), "einspeicherung_gwh": round(sum(hist[t]["i"] for t in tage) / len(tage)),
                       "start": round(hist[tage[0]]["full"], 1), "ende": round(hist[tage[-1]]["full"], 1)})
    alle = sorted(hist)
    werte = [hist[t]["i"] for t in alle]
    pre = [0.0]
    for v in werte:
        pre.append(pre[-1] + v)
    best, best_i = 0.0, 0
    for i in range(0, len(werte) - laenge + 1):
        m = (pre[i + laenge] - pre[i]) / laenge
        if m > best:
            best, best_i = m, i
    wtage = [t for t in alle if int(t[5:7]) >= 11 or int(t[5:7]) <= 3]
    wi = sorted(hist[t]["i"] for t in wtage)
    return {"winter": winter, "tagesmax_winter_gwh": round(wi[-1]), "tages_p95_winter_gwh": round(wi[int(0.95 * (len(wi) - 1))]),
            "hoechster_durchschnitt_winter_gwh": max((w["einspeicherung_gwh"] for w in winter), default=None),
            "hoechster_durchschnitt_beliebig_gwh": round(best), "hoechster_durchschnitt_von": alle[best_i], "hoechster_durchschnitt_bis": alle[best_i + laenge - 1],
            "laenge_tage": laenge}


def umfeld_vorausschau(anlagen, nat_hist, nat_fit, temp, tmaps, start, bis, ziel_tag, basis=15.0):
    """Vorausschau je Speicher im Umfeld Brandenburgs (eigene Entnahme-Historie, eigene Höchstleistung) und zusammen.

    anlagen: Liste von {"name", "region", "hist"}. Ohne ausreichende eigene Historie wird die Entnahme über den Anteil
    am deutschen Verlauf geschätzt, ohne beobachtete Leistung bei niedrigem Füllstand gilt die Hälfte der Höchstleistung (Annahme).
    """
    res, summe = [], {}
    letzte_nat = sorted(nat_hist)[-30:]
    nat_w30 = sum(nat_hist[t]["w"] for t in letzte_nat) or 1.0
    for a in anlagen:
        h = a["hist"]
        tage = sorted(h)
        if not tage:
            continue
        last = tage[-1]
        r0 = h[last]
        kap, stock = r0["kap"], r0["twh"]
        if kap <= 0:
            continue
        l7 = [h[t]["i"] for t in tage[-7:]]
        i7 = sum(l7) / len(l7)
        hinweise = []
        try:
            fit = fit_entnahme(h, temp, basis)
            if fit["b"] <= 0:
                raise ValueError("kein Temperaturzusammenhang")
        except ValueError:
            anteil = (sum(h[t]["w"] for t in tage[-30:] if t in nat_hist) / nat_w30) if nat_w30 else 0.0
            fit = {"a": nat_fit["a"] * anteil, "b": nat_fit["b"] * anteil, "r2": None, "n": 0}
            hinweise.append("Entnahme über Anteil am deutschen Verlauf geschätzt")
        w_alle = [h[t]["w"] for t in tage]
        hoch_kand = [h[t]["w"] for t in tage if h[t]["full"] >= 30]
        hoch = sorted(hoch_kand)[int(0.995 * (len(hoch_kand) - 1))] if len(hoch_kand) >= 30 else max(w_alle)
        hoch = max(hoch, 1.0)
        tief = cap_tief(h)
        if tief is None:
            tief = 0.5 * hoch
            hinweise.append("Leistung bei niedrigem Füllstand nie beobachtet, Hälfte der Höchstleistung angenommen")
        tief = min(tief, hoch)
        eintrag = {"name": a["name"], "region": a.get("region", ""), "gastag": last, "fuellstand_prozent": round(r0["full"], 1), "gas_twh": round(stock, 2),
                   "kapazitaet_twh": round(kap, 2), "ausspeicherleistung_gemeldet_gwh": round(r0.get("wcap", 0) or 0),
                   "hoechste_entnahme_gwh": round(max(w_alle)), "leistung_hoch_gwh": round(hoch), "leistung_tief_gwh": round(tief),
                   "einspeicherung_7t_gwh": round(i7, 1), "hinweise": hinweise, "szenarien": {}}
        for name, tm in tmaps.items():
            eintrag["szenarien"][name] = {}
            for var in ("konstant", "faellt"):
                sim = simuliere(start, stock, kap, i7, tm, bis, fit, cap_fn(var, hoch, tief), basis)
                eintrag["szenarien"][name][var] = {"fuellstand_ziel_tag": wert_am(sim["verlauf"], ziel_tag), "fuellstand_ende": sim["verlauf"][-1][1],
                                                  "erreicht": sim["erreicht"], "erster_engpass": sim["erster_engpass"], "engpass_tage": sim["engpass_tage"]}
                bucket = summe.setdefault((name, var), {"kap": 0.0, "pfade": []})
                bucket["kap"] += kap
                bucket["pfade"].append((kap, sim["verlauf"]))
        res.append(eintrag)
    agg = {}
    for (name, var), b in summe.items():
        tage = [t for t, _ in b["pfade"][0][1]]
        verlauf = []
        for k, t in enumerate(tage):
            st = sum(kap * v[k][1] / 100.0 for kap, v in b["pfade"])
            verlauf.append([t, round(st / b["kap"] * 100, 1)])
        erreicht = {}
        for marke in (30, 20, 10):
            for t, v in verlauf:
                if v < marke:
                    erreicht[marke] = t
                    break
        agg.setdefault(name, {})[var] = {"verlauf": verlauf[::2], "fuellstand_ziel_tag": wert_am(verlauf, ziel_tag), "fuellstand_ende": verlauf[-1][1], "erreicht": erreicht}
    return {"anlagen": res, "gesamt": agg, "gesamt_kapazitaet_twh": round(sum(a["kapazitaet_twh"] for a in res), 2),
            "gesamt_gas_twh": round(sum(a["gas_twh"] for a in res), 2)}


def vorausschau(hist, temp, wetter, cfg, stand_tag, import_ref=None, strom=None, extrem=None):
    """Hauptfunktion: Szenarien mild/normal/kalt, je mit konstanter und fallender Ausspeicherleistung."""
    basis = cfg.get("heizgrenze_c", 15)
    fit = fit_entnahme(hist, temp, basis)
    fit_alt_r2 = fit["r2"]
    fit_einfach = dict(fit)
    hoch, tief = cap_hoch(hist), cap_tief(hist)
    if tief is not None:
        tief = min(tief, hoch)
    start_tag = s2d(stand_tag)
    r0 = hist[stand_tag]
    letzte = [hist[d2s(start_tag - timedelta(days=k))] for k in range(0, 7) if d2s(start_tag - timedelta(days=k)) in hist]
    i_tag = sum(x["i"] for x in letzte) / len(letzte)
    heute = datetime.utcnow().date()
    wj_jetzt = winterjahr(heute)
    neu_aktiv = neues_modell_aktiv(start_tag)  # Datumsumschaltung: ab 1.12. Netto-Modell
    normal = klima(temp, heute.year - 1)
    mittel, off_kalt, off_mild, _ = winter_abweichungen(temp)
    fc = {}
    if wetter and wetter.get("deutschland"):
        for t, v in zip(wetter["tage"], wetter["deutschland"]):
            if v is not None:
                fc[t] = v
    fc_ende = max(fc) if fc else None
    bis = s2d(cfg["horizont"])

    def tmap_fuer(offset):
        def f(d):
            s = d2s(d)
            if s in fc:
                return fc[s]
            return normal.get(s[5:], 5.0) + (offset if (fc_ende is None or s > fc_ende) else 0.0)
        return f

    # Weitere Faktoren: Gaskraftwerke (Kälte, Wind, Sonne, Kohle, Strompreis), Kalender, Gaspreis, Kältenachwirkung, Aktualität
    verstr = {"aktiv": False, "grund": "keine Daten"}
    extra_fn_fuer = None
    wp10 = None
    modell2 = None
    try:
        if strom and strom.get("gas_mwh") and strom.get("wind"):
            eta = strom.get("eta", 0.5)
            kohle = strom.get("kohle") if strom.get("kohle") and len(strom["kohle"]) > 500 else None
            preis = strom.get("preis") if strom.get("preis") and len(strom["preis"]) > 500 else None
            ttf = strom.get("ttf") if strom.get("ttf") and len(strom["ttf"]) > 500 else None
            fv = fit_strom_voll(strom["gas_mwh"], temp, strom["wind"], kohle, preis, basis, eta)
            fit2 = fit_entnahme_voll(hist, temp, strom["wind"], strom["gas_mwh"], ttf, eta, basis, wj_jetzt)
            ttf_geprueft = fit2["ttf"]
            ttf_verworfen = False
            if ttf is not None and fit2["ttf"] is not None and fit2["ttf"] >= 0:
                # Ein höherer Preis kann nicht mehr Entnahme verursachen: Scheinzusammenhang (Krisenjahre), Term verwerfen
                fit2 = fit_entnahme_voll(hist, temp, strom["wind"], strom["gas_mwh"], None, eta, basis, wj_jetzt)
                ttf_verworfen = True
            wclim = klima({t: v[0] for t, v in strom["wind"].items()}, heute.year - 1)
            rclim = klima({t: v[1] for t, v in strom["wind"].items()}, heute.year - 1)
            fcw, fcr = {}, {}
            if wetter and wetter.get("wind"):
                for t, w_, r_ in zip(wetter["tage"], wetter["wind"], wetter.get("strahlung") or [None] * len(wetter["tage"])):
                    if w_ is not None and r_ is not None:
                        fcw[t], fcr[t] = w_, r_
            winter_w = sorted(v[0] for t, v in strom["wind"].items() if int(t[5:7]) >= 11 or int(t[5:7]) <= 3)
            winter_r = sorted(v[1] for t, v in strom["wind"].items() if int(t[5:7]) >= 11 or int(t[5:7]) <= 3)
            wp10 = winter_w[int(0.10 * (len(winter_w) - 1))]
            rp25 = winter_r[int(0.25 * (len(winter_r) - 1))]
            jahr_f = bis.year
            # Zukunftswerte der Eingänge: Kohlestrom, Strompreis und Gaspreis bleiben auf dem Stand der letzten Tage
            def letztes_mittel(reihe, n):
                ks = sorted(reihe)[-n:]
                return sum(reihe[k] for k in ks) / len(ks) if ks else None
            kohle_now = (letztes_mittel(kohle, 7) / 1000.0) if kohle else None
            preis_now = letztes_mittel(preis, 14) if preis else None
            ttf_now = letztes_mittel(ttf, 30) if ttf else None

            def wetter_tag(d):
                sd = d2s(d)
                if sd in fcw:
                    return fcw[sd], fcr[sd]
                return wclim.get(sd[5:], winter_w[len(winter_w) // 2]), rclim.get(sd[5:], winter_r[len(winter_r) // 2])

            # Nachführung des Kraftwerksgases an die letzten Tage (klingt über 3 Wochen ab)
            bias_gas = 0.0
            try:
                abw = []
                if wetter and wetter.get("wind"):
                    for t, tt, w_, r_ in zip(wetter["tage"], wetter["deutschland"], wetter["wind"], wetter.get("strahlung") or []):
                        if t in strom["gas_mwh"] and tt is not None and w_ is not None and r_ is not None and t < d2s(heute):
                            kn = kohle[t] / 1000.0 if (kohle and t in kohle) else kohle_now
                            pn = preis[t] if (preis and t in preis) else preis_now
                            abw.append(strom["gas_mwh"][t] / 1000.0 / eta - gas_strom_voll(fv, tt, w_, r_, kn, pn, s2d(t), basis))
                abw = abw[-7:]
                if len(abw) >= 3:
                    bias_gas = sum(abw) / len(abw)
            except Exception:  # noqa: BLE001
                bias_gas = 0.0

            def rest_fn(tmap, wfun=None, flaute=False):
                wfun = wfun or wetter_tag

                def fnc(d):
                    w_, r_ = wfun(d)
                    g_norm = gas_strom_voll(fv, tmap(d), w_, r_, kohle_now, preis_now, d, basis) + bias_gas * max(0.0, 1.0 - max(0, (d - heute).days) / 21.0)
                    zusatz = fit2["e"] * g_norm
                    if flaute and date(jahr_f, 1, 11) <= d <= date(jahr_f, 1, 24):
                        g_fl = gas_strom_voll(fv, tmap(d), min(w_, wp10), min(r_, rp25), kohle_now, preis_now, d, basis)
                        zusatz = fit2["e"] * g_norm + min(fit2["e"], 1.0) * (g_fl - g_norm)
                    sat, sun, hol = kalender(d)
                    z = fit2["lag"] * mean_hdd_lag(tmap, d, basis) + fit2["wind"] * w_ + fit2["sat"] * sat + fit2["sun"] * sun + fit2["hol"] * hol
                    if fit2.get("jan"):
                        z += fit2["jan"] * hochwinter(d)
                    if fit2["ttf"] is not None and ttf_now is not None:
                        z += fit2["ttf"] * ttf_now
                    return z + zusatz
                return fnc

            extra_fn_fuer = lambda tmap, flaute=False: rest_fn(tmap, None, flaute)  # noqa: E731
            nutzen = fit2["r2"] - fit["r2"]
            winter_tage = [t for t in strom["gas_mwh"] if int(t[5:7]) >= 11 or int(t[5:7]) <= 3]
            gw = sorted(strom["gas_mwh"][t] / 1000.0 / eta for t in winter_tage)
            tg = sorted(strom["gas_mwh"])
            mw14 = 0.0
            for i2 in range(0, len(tg) - 14):
                fen = tg[i2:i2 + 14]
                if all(int(t[5:7]) >= 11 or int(t[5:7]) <= 3 for t in fen):
                    mw14 = max(mw14, sum(strom["gas_mwh"][t] for t in fen) / 14 / 1000.0 / eta)
            aktiv = fit2["e"] > 0 and nutzen > 0.005 and fv["r2"] > 0.3
            verstr = {"aktiv": aktiv, "grund": None if aktiv else "kein ausreichender Zusammenhang in den Daten", "wirkungsgrad": eta,
                      "fit_strom": {"r2": round(fv["r2"], 2), "n": fv["n"], "wind_gwh_je_ms": round(fv["c_wind"], 2), "kaelte_gwh_je_grad": round(fv["b_hdd"], 2), "strahlung_gwh_je_mj": round(fv["d_rad"], 2),
                                    "kohle_gwh_je_gwh": round(fv["k_kohle"], 2) if fv["k_kohle"] is not None else None, "strompreis_gwh_je_euro": round(fv["k_preis"], 3) if fv["k_preis"] is not None else None},
                      "fit_entnahme": {"e": round(fit2["e"], 2), "r2_neu": round(fit2["r2"], 2), "r2_alt": round(fit["r2"], 2)},
                      "winter": {"mittel_gwh_gas": round(sum(gw) / len(gw)), "p95_gwh_gas": round(gw[int(0.95 * (len(gw) - 1))]), "max14_gwh_gas": round(mw14)}, "wind_p10_ms": round(wp10, 1)}
            if aktiv and neu_aktiv:
                # Netto-Modell (ab 1.12.): ersetzt die Entnahme-Schätzung; rest_fn greift über fit2 darauf zu
                try:
                    fit2n = fit_netto(hist, temp, strom["wind"], strom["gas_mwh"], eta, basis)
                    if fit2n["b"] > 0:
                        fit2 = fit2n
                        ttf_verworfen = False
                        verstr["fit_netto"] = {"r2": round(fit2n["r2"], 2), "n": fit2n["n"], "hochwinter_gwh": round(fit2n["jan"]), "e": round(fit2n["e"], 2)}
                    else:
                        neu_aktiv = False
                except ValueError:
                    neu_aktiv = False
            letzter_tag = max(strom["gas_mwh"])
            verstr["aktuell"] = {"tag": letzter_tag, "gas_mw": round(strom["gas_mwh"][letzter_tag] / 24.0), "gas_gwh_tag": round(strom["gas_mwh"][letzter_tag] / 1000.0 / eta)}
            verstr["abweichung_letzte_tage_gwh"] = round(bias_gas)
            vor = []
            for k in range(0, 14):
                dd = heute + timedelta(days=k)
                w_, r_ = wetter_tag(dd)
                tt = wetter["deutschland"][wetter["tage"].index(d2s(dd))] if wetter and d2s(dd) in wetter.get("tage", []) else 5.0
                vor.append([d2s(dd), round(w_, 1), round(gas_strom_voll(fv, tt, w_, r_, kohle_now, preis_now, dd, basis) + bias_gas * max(0.0, 1.0 - k / 21.0))])
            verstr["vorschau"] = vor
            modell2 = {"ttf_geprueft": ttf_geprueft if ttf_verworfen else None, "fit": fit2, "fv": fv, "kohle_now": kohle_now, "preis_now": preis_now, "ttf_now": ttf_now, "rest_fn": rest_fn, "wetter_tag": wetter_tag, "wclim": wclim, "rclim": rclim,
                       "fcw": fcw, "strom": strom}
            if aktiv:
                fit = {"a": fit2["a"], "b": fit2["b"], "r2": fit2["r2"], "n": fit2["n"]}
                if fit2.get("netto"):
                    fit["netto"] = True
            else:
                extra_fn_fuer = None
                modell2 = None
        else:
            verstr = {"aktiv": False, "grund": (strom or {}).get("fehler") or "keine Daten"}
    except Exception as e:  # noqa: BLE001
        verstr = {"aktiv": False, "grund": f"{type(e).__name__}: {e}"[:200]}
        extra_fn_fuer = None
        modell2 = None

    if not (verstr.get("aktiv") and modell2 and fit.get("netto")):
        neu_aktiv = False
    i_sim = 0.0 if neu_aktiv else i_tag  # Netto-Modell: Einspeicherung steckt schon im Modell
    kal = lade_kalibrierung()
    fit = dict(fit, faktor=kal["faktor"])
    # Nachführung: Weicht die tatsächliche Entnahme der letzten Tage vom Modell ab, wird die Abweichung auf die Vorschau übertragen (klingt über 4 Wochen ab)
    # Altmodell: 7 Tage, volles Gewicht. Netto-Modell: 14 Tage, halbes Gewicht (ruhiger, in der Rückrechnung besser).
    nach_wert, nach_n = 0.0, 0
    nach_tage, nach_faktor = (14, 0.5) if neu_aktiv else (7, 1.0)
    if extra_fn_fuer and verstr.get("aktiv") and modell2 and neu_aktiv:
        try:
            def t_verg(dd):
                sd = d2s(dd)
                return temp[sd] if sd in temp else fc.get(sd, normal.get(sd[5:], 5.0))

            def w_verg(dd):
                w_a = strom["wind"].get(d2s(dd))
                return (w_a[0], w_a[1]) if w_a else modell2["wetter_tag"](dd)
            fn_v = modell2["rest_fn"](t_verg, w_verg)
            nach_wert, nach_n = nachfuehrung(hist, start_tag, lambda dd: mit_faktor(fit, fit["a"] + fit["b"] * hdd(t_verg(dd), basis) + fn_v(dd)), nach_tage, nach_faktor, 7, True)
        except Exception:  # noqa: BLE001
            nach_wert, nach_n = 0.0, 0
    if extra_fn_fuer and verstr.get("aktiv") and modell2:
        try:
            if neu_aktiv:
                raise StopIteration  # Netto-Modell: schon oben berechnet, hier nur noch auf die Vorschau übertragen
            tm0 = tmap_fuer(0.0)
            fn0 = modell2["rest_fn"](tm0)
            res_l = []
            for k in range(0, 7):
                dd = start_tag - timedelta(days=k)
                sd = d2s(dd)
                if sd in hist and sd in fc:
                    pred = max(0.0, mit_faktor(fit, fit["a"] + fit["b"] * hdd(tm0(dd), basis) + fn0(dd)))
                    res_l.append(hist[sd]["w"] - pred)
            if len(res_l) >= 4:
                nach_wert, nach_n = sum(res_l) / len(res_l), len(res_l)
        except StopIteration:
            pass
        except Exception:  # noqa: BLE001
            nach_wert, nach_n = 0.0, 0
        _basis_fn = extra_fn_fuer

        def extra_fn_fuer(tmap, flaute=False, _b=_basis_fn):  # noqa: F811
            f0 = _b(tmap, flaute)
            return lambda d: f0(d) + nach_wert * max(0.0, 1.0 - max(0, (d - heute).days) / 28.0)
        if modell2:
            _rest0 = modell2["rest_fn"]
            modell2["rest_fn"] = lambda tmap, wfun=None, flaute=False: (lambda f1: (lambda d: f1(d) + nach_wert * max(0.0, 1.0 - max(0, (d - heute).days) / 28.0)))(_rest0(tmap, wfun, flaute))

    kalt_def = "kältester Winter seit 2018 (Mitteltemperatur Nov. bis März)"
    if neu_aktiv:
        try:
            alle_t = dict(temp)
            for tage_x in ((extrem or {}).get("winter") or {}).values():
                alle_t.update(tage_x)
            wm_alle = sorted(winter_abweichungen(alle_t)[3].values())
            if len(wm_alle) >= 12:
                off_kalt = min(off_kalt, wm_alle[int(round(0.1 * (len(wm_alle) - 1)))] - mittel)
                kalt_def = f"unteres Zehntel der {len(wm_alle)} Winter seit 2009 (Mitteltemperatur Nov. bis März), gegen das Mittel seit 2018"
        except Exception:  # noqa: BLE001
            pass
    szen = {}
    tmaps = {}
    for name, off in (("mild", off_mild), ("normal", 0.0), ("kalt", off_kalt)):
        tmaps[name] = tmap_fuer(off)
        szen[name] = {"abweichung_c": round(off, 1)}
        if name == "kalt":
            szen[name]["definition"] = kalt_def
        for var in ("konstant", "faellt"):
            sim = simuliere(start_tag + timedelta(days=1), r0["twh"], r0["kap"], i_sim, tmap_fuer(off), bis, fit, cap_fn(var, hoch, tief), basis, 0.0, extra_fn_fuer(tmap_fuer(off)) if extra_fn_fuer else None)
            ziel_tag = cfg["ziel"]["datum"]
            szen[name][var] = {"verlauf": sim["verlauf"][::2], "fuellstand_ziel_tag": wert_am(sim["verlauf"], ziel_tag),
                               "fuellstand_ende": sim["verlauf"][-1][1], "erreicht": sim["erreicht"],
                               "engpass_tage": sim["engpass_tage"], "ungedeckt_twh": sim["ungedeckt_twh"],
                               "fehl_twh": sim["fehl_twh"], "fehl_tage": sim["fehl_tage"], "fehl_erster": sim["fehl_erster"], "fehl_spitze_gwh": sim["fehl_spitze_gwh"]}
    # Einfaches Vergleichsmodell: nur Temperatur, ohne Zusatzfaktoren
    einfach = {}
    try:
        for name in ("mild", "normal", "kalt"):
            sim_e = simuliere(start_tag + timedelta(days=1), r0["twh"], r0["kap"], i_tag, tmaps[name], bis, fit_einfach, cap_fn("konstant", hoch, tief), basis)
            einfach[name] = {"fuellstand_ziel_tag": wert_am(sim_e["verlauf"], cfg["ziel"]["datum"]), "fuellstand_ende": sim_e["verlauf"][-1][1], "unter20": sim_e["erreicht"].get(20), "leer": sim_e["erreicht"].get("leer")}
    except Exception:  # noqa: BLE001
        einfach = {}
    # Vorjahre tatsächlich
    vor = []
    for y in range(2018, heute.year):
        a, b, c = d2s(date(y, 11, 12)), d2s(date(y + 1, 2, 1)), d2s(date(y + 1, 3, 31))
        if a in hist and b in hist and c in hist:
            vor.append({"winter": f"{y}/{str(y + 1)[2:]}", "start": round(hist[a]["full"], 1), "feb": round(hist[b]["full"], 1), "maerz": round(hist[c]["full"], 1)})
    vorjahr_verlauf = []
    y0 = heute.year - 1 if heute.month >= 7 else heute.year - 2
    for k in range(0, 160, 2):
        d = date(y0, 11, 11) + timedelta(days=k)
        if d2s(d) in hist:
            vorjahr_verlauf.append([d2s(date(d.year + 1, d.month, d.day)), round(hist[d2s(d)]["full"], 1)])
    exr = None
    if verstr.get("aktiv") and modell2:
        f2, fv2, st = modell2["fit"], modell2["fv"], modell2["strom"]
        kohle_h = st.get("kohle") if st.get("kohle") and len(st["kohle"]) > 500 else None
        preis_h = st.get("preis") if st.get("preis") and len(st["preis"]) > 500 else None
        ttf_h = st.get("ttf") if st.get("ttf") and len(st["ttf"]) > 500 else None

        def exr(d):
            sd = d2s(d)
            w_ = st["wind"].get(sd)
            if not w_:
                return 0.0
            kn = kohle_h[sd] / 1000.0 if (kohle_h and sd in kohle_h) else modell2["kohle_now"]
            pn = preis_h[sd] if (preis_h and sd in preis_h) else modell2["preis_now"]
            g = gas_strom_voll(fv2, temp.get(sd, 5.0), w_[0], w_[1], kn, pn, d, basis)
            sat, sun, hol = kalender(d)
            lag = mean_hdd_lag(lambda dd: temp.get(d2s(dd), 5.0), d, basis)
            tt = None
            if ttf_h:
                vals = [ttf_h[d2s(d - timedelta(days=k))] for k in range(1, 31) if d2s(d - timedelta(days=k)) in ttf_h]
                tt = sum(vals) / len(vals) if vals else None
            z = f2["e"] * g + f2["lag"] * lag + f2["wind"] * w_[0] + f2["sat"] * sat + f2["sun"] * sun + f2["hol"] * hol
            if f2.get("jan"):
                z += f2["jan"] * hochwinter(d)
            if f2["ttf"] is not None and tt is not None:
                z += f2["ttf"] * tt
            return z
    rr = rueckrechnung(hist, temp, fit, cap_fn("konstant", hoch, tief), basis, exr)
    fehler = [abs(o["fehler_1_feb"]) for o in rr]
    # Empfindlichkeit: Was, wenn Importe teilweise wegfallen (zusätzlicher Entnahmebedarf je Tag)?
    start_sim = start_tag + timedelta(days=1)
    ziel_tag = cfg["ziel"]["datum"]
    pn = (import_ref or {}).get("pipeline_netto") or 0
    lg = (import_ref or {}).get("lng") or 0
    nor = (import_ref or {}).get("norwegen") or 0
    ges = pn + lg
    faelle = [("Importe 10 % niedriger", 0.10 * ges), ("Importe 20 % niedriger", 0.20 * ges)]
    if lg:
        faelle.append(("LNG fällt ganz aus", lg))
    if nor:
        faelle.append(("Norwegen fällt ganz aus", nor))
    empf = []
    if verstr.get("aktiv") and extra_fn_fuer:
        gn = extra_fn_fuer(tmaps["normal"], False)
        gf = extra_fn_fuer(tmaps["normal"], True)
        tage_fl = [date(bis.year, 1, 11) + timedelta(days=k) for k in range(14)]
        extra_mittel = sum(gf(x) - gn(x) for x in tage_fl) / 14
        verstr["flaute"] = {"zeitraum": "11. bis 24. Januar", "zusatz_gwh_tag": round(extra_mittel)}
        eintrag_f = {"fall": "Windflaute und trübes Wetter, 14 Tage im Januar (Gaskraftwerke laufen mehr)", "gwh_tag": round(extra_mittel)}
        for name in ("normal", "kalt"):
            sim = simuliere(start_sim, r0["twh"], r0["kap"], i_sim, tmaps[name], bis, fit, cap_fn("faellt", hoch, tief), basis, 0.0, extra_fn_fuer(tmaps[name], True))
            eintrag_f[name] = {"fuellstand_ziel_tag": wert_am(sim["verlauf"], ziel_tag), "fuellstand_ende": sim["verlauf"][-1][1], "erreicht": sim["erreicht"],
                               "fehl_twh": sim["fehl_twh"], "fehl_tage": sim["fehl_tage"], "fehl_erster": sim["fehl_erster"], "fehl_spitze_gwh": sim["fehl_spitze_gwh"]}
        empf.append(eintrag_f)
    # Was bringt Sparen? Verbrauch um x % unter dem Jahresmittel (negativer Zusatzbedarf), bis Winterende
    verbrauch_gwh = (import_ref or {}).get("verbrauch_winter_gwh") or cfg["jahresverbrauch_twh"] / 365.0 * 1000.0  # Winterverbrauch laut Bundesnetzagentur (Nov. bis März), sonst Jahresmittel
    sparen = []
    for text, anteil in (("5 % weniger Verbrauch", 0.05), ("10 % weniger Verbrauch", 0.10), ("17,6 % weniger Verbrauch (so viel wie 2022)", 0.176)):
        e_ = {"fall": text, "anteil": anteil, "gwh_tag": round(verbrauch_gwh * anteil)}
        for name in ("normal", "kalt"):
            sim = simuliere(start_sim, r0["twh"], r0["kap"], i_sim, tmaps[name], bis, fit, cap_fn("faellt", hoch, tief), basis, -verbrauch_gwh * anteil, extra_fn_fuer(tmaps[name]) if extra_fn_fuer else None)
            e_[name] = {"fuellstand_ziel_tag": wert_am(sim["verlauf"], ziel_tag), "fuellstand_ende": sim["verlauf"][-1][1], "erreicht": sim["erreicht"],
                        "fehl_twh": sim["fehl_twh"], "fehl_tage": sim["fehl_tage"], "fehl_erster": sim["fehl_erster"], "fehl_spitze_gwh": sim["fehl_spitze_gwh"]}
        sparen.append(e_)
    if (import_ref or {}).get("kaelte_ausland_gwh"):
        xk = float(import_ref["kaelte_ausland_gwh"])
        eintrag_k = {"fall": "Kältewelle in den Nachbarländern, 14 Tage im Januar (weniger Importe)", "gwh_tag": round(xk), "schwach": not import_ref.get("kaelte_ausland_beleg", False)}
        for name in ("normal", "kalt"):
            basis_fn = extra_fn_fuer(tmaps[name]) if extra_fn_fuer else None

            def ex_k(d, basis_fn=basis_fn):
                z = basis_fn(d) if basis_fn else 0.0
                return z + (xk if date(bis.year, 1, 11) <= d <= date(bis.year, 1, 24) else 0.0)
            sim = simuliere(start_sim, r0["twh"], r0["kap"], i_sim, tmaps[name], bis, fit, cap_fn("faellt", hoch, tief), basis, 0.0, ex_k)
            eintrag_k[name] = {"fuellstand_ziel_tag": wert_am(sim["verlauf"], ziel_tag), "fuellstand_ende": sim["verlauf"][-1][1], "erreicht": sim["erreicht"],
                               "fehl_twh": sim["fehl_twh"], "fehl_tage": sim["fehl_tage"], "fehl_erster": sim["fehl_erster"], "fehl_spitze_gwh": sim["fehl_spitze_gwh"]}
        empf.append(eintrag_k)
    for text, extra in faelle:
        eintrag = {"fall": text, "gwh_tag": round(extra)}
        for name in ("normal", "kalt"):
            sim = simuliere(start_sim, r0["twh"], r0["kap"], i_sim, tmaps[name], bis, fit, cap_fn("faellt", hoch, tief), basis, extra, extra_fn_fuer(tmaps[name]) if extra_fn_fuer else None)
            eintrag[name] = {"fuellstand_ziel_tag": wert_am(sim["verlauf"], ziel_tag), "fuellstand_ende": sim["verlauf"][-1][1], "erreicht": sim["erreicht"],
                             "fehl_twh": sim["fehl_twh"], "fehl_tage": sim["fehl_tage"], "fehl_erster": sim["fehl_erster"], "fehl_spitze_gwh": sim["fehl_spitze_gwh"]}
        empf.append(eintrag)
    # Wie viel mehr Einspeicherung wäre nötig?
    start_sim = start_tag + timedelta(days=1)
    laenge = (bis - start_sim).days + 1
    ziel_tag = cfg["ziel"]["datum"]
    ziel_p = float(cfg["ziel"]["prozent"])
    mind_ende = float(cfg.get("mindest_ende_prozent", 10))
    ref_netto = (import_ref or {}).get("pipeline_netto"), (import_ref or {}).get("lng")
    bedarf = {}
    for name in ("mild", "normal", "kalt"):
        cf = cap_fn("konstant", hoch, tief)
        a1 = mindest_einspeicherung(start_sim, r0["twh"], r0["kap"], tmaps[name], bis, fit, cf, basis, lambda x: x["verlauf"][-1][1], mind_ende, 4000.0, extra_fn_fuer(tmaps[name]) if extra_fn_fuer else None)
        a2 = mindest_einspeicherung(start_sim, r0["twh"], r0["kap"], tmaps[name], bis, fit, cf, basis,
                                    lambda x: wert_am(x["verlauf"], ziel_tag) if wert_am(x["verlauf"], ziel_tag) is not None else 0.0, ziel_p, 4000.0, extra_fn_fuer(tmaps[name]) if extra_fn_fuer else None)
        def paket(x):
            if x is None:
                return {"noetig_gwh": None}
            if neu_aktiv:  # Netto-Modell: x ist die zusätzliche Einspeicherung über das Übliche hinaus
                return {"noetig_gwh": round(x + i_tag), "zusatz_gwh": round(x), "faktor": round((x + i_tag) / i_tag, 1) if i_tag > 1 else None}
            return {"noetig_gwh": round(x), "zusatz_gwh": round(max(0.0, x - i_tag)), "faktor": round(x / i_tag, 1) if i_tag > 1 else None}
        bedarf[name] = {"nicht_leer": paket(a1), "vorgabe_1_feb": paket(a2)}
    his = einspeicher_historie(hist, temp, laenge)
    quote = None
    if ref_netto[0] is not None and ref_netto[1] is not None:
        quote = round(ref_netto[0] + ref_netto[1])
    einsp = {"jetzt_gwh": round(i_tag), "mindest_ende_prozent": mind_ende, "szenarien": bedarf, "historie": his,
             "einspeicherleistung_gemeldet_gwh": round(r0.get("icap", 0)) if r0.get("icap") else None, "importe_gwh": quote}
    verbrauch_tag = cfg["jahresverbrauch_twh"] / 365.0
    # Wetterläufe der Vorjahre als Szenarien (statt nur mild/normal/kalt)
    analog = None
    try:
        sim_start = start_tag + timedelta(days=1)
        runs = []
        for y in range(2018, heute.year):
            def datum_a(d, y=y):
                jj = y if d.month >= 7 else y + 1
                tag = 28 if (d.month == 2 and d.day == 29) else d.day
                return date(jj, d.month, tag)

            def tm_y(d, y=y):
                sd = d2s(d)
                if sd in fc:
                    return fc[sd]
                return temp.get(d2s(datum_a(d, y)), normal.get(sd[5:], 5.0))

            wf = None
            if modell2:
                def wf(d, y=y):
                    sd = d2s(d)
                    if sd in modell2["fcw"]:
                        return modell2["wetter_tag"](d)
                    w_a = modell2["strom"]["wind"].get(d2s(datum_a(d, y)))
                    return (w_a[0], w_a[1]) if w_a else modell2["wetter_tag"](d)
            ex = modell2["rest_fn"](tm_y, wf) if modell2 else None
            sim = simuliere(sim_start, r0["twh"], r0["kap"], i_sim, tm_y, bis, fit, cap_fn("konstant", hoch, tief), basis, 0.0, ex)
            runs.append({"winter": f"{y}/{str(y + 1)[2:]}", "ziel": wert_am(sim["verlauf"], cfg["ziel"]["datum"]), "ende": sim["verlauf"][-1][1],
                         "unter20": sim["erreicht"].get(20), "leer": sim["erreicht"].get("leer"), "verlauf": sim["verlauf"]})
        if runs:
            tage_a = [t for t, _ in runs[0]["verlauf"]]
            band_min, band_max, band_med = [], [], []
            for k, t in enumerate(tage_a):
                vals = sorted(r["verlauf"][k][1] for r in runs)
                if k % 2 == 0:
                    band_min.append([t, vals[0]])
                    band_max.append([t, vals[-1]])
                    band_med.append([t, vals[len(vals) // 2]])
            zi = sorted(r["ziel"] for r in runs if r["ziel"] is not None)
            en = sorted(r["ende"] for r in runs)
            u20 = sorted(r["unter20"] for r in runs if r["unter20"])
            analog = {"anzahl": len(runs), "winter": [{k: v for k, v in r.items() if k != "verlauf"} for r in runs],
                      "band": {"min": band_min, "max": band_max, "median": band_med},
                      "ziel": {"min": zi[0], "median": zi[len(zi) // 2], "max": zi[-1]}, "ende": {"min": en[0], "median": en[len(en) // 2], "max": en[-1]},
                      "unter20": {"frueh": u20[0] if u20 else None, "spaet": u20[-1] if u20 else None, "anzahl": len(u20)}}
    except Exception as e:  # noqa: BLE001
        analog = {"fehler": f"{type(e).__name__}: {e}"[:200]}
    # Extremwinter: reale Temperaturen kalter Winter (Open-Meteo Archiv) ab Ende der Wettervorhersage durchgerechnet, nicht als Modellannahme
    extrem_res = None
    try:
        if extrem and extrem.get("winter"):
            extrem_res = []
            sim_start = start_tag + timedelta(days=1)
            for name, tage_e in sorted(extrem["winter"].items()):
                if name not in ("2009/10", "2010/11"):
                    continue
                y = int(name[:4])

                def datum_e(d, y=y):
                    jj = y if d.month >= 7 else y + 1
                    return date(jj, d.month, 28 if (d.month == 2 and d.day == 29) else d.day)

                def tm_e(d, tage_e=tage_e):
                    sd = d2s(d)
                    if sd in fc:
                        return fc[sd]
                    return tage_e.get(d2s(datum_e(d)), normal.get(sd[5:], 5.0))

                wf_e = None
                if modell2:
                    def wf_e(d):
                        sd = d2s(d)
                        return modell2["wetter_tag"](d)  # Wind/Strahlung: Durchschnitt, für 2009 bis 2011 liegen keine passenden Winddaten vor
                ex_e = modell2["rest_fn"](tm_e, wf_e) if modell2 else None
                sim = simuliere(sim_start, r0["twh"], r0["kap"], i_sim, tm_e, bis, fit, cap_fn("konstant", hoch, tief), basis, 0.0, ex_e)
                djf = [tage_e[t] for t in tage_e if t[5:7] in ("12", "01", "02")]
                djf_n = [normal.get(t[5:], None) for t in tage_e if t[5:7] in ("12", "01", "02")]
                djf_n = [x for x in djf_n if x is not None]
                extrem_res.append({"winter": name, "mittel_djf_c": round(sum(djf) / len(djf), 1) if djf else None,
                                   "normal_djf_c": round(sum(djf_n) / len(djf_n), 1) if djf_n else None,
                                   "ziel": wert_am(sim["verlauf"], cfg["ziel"]["datum"]), "ende": sim["verlauf"][-1][1],
                                   "unter20": sim["erreicht"].get(20), "leer": sim["erreicht"].get("leer"),
                                   "fehl_twh": sim["fehl_twh"], "fehl_tage": sim["fehl_tage"], "fehl_erster": sim["fehl_erster"], "fehl_spitze_gwh": sim["fehl_spitze_gwh"],
                                   "verlauf": sim["verlauf"][::2]})
    except Exception as e:  # noqa: BLE001
        extrem_res = [{"fehler": f"{type(e).__name__}: {e}"[:200]}]
    # Wahrscheinlichkeiten aus vielen Wetterjahren, nötige Einsparung, Spitzentag
    risiko = None
    band = None
    try:
        alt = (extrem or {}).get("winter", {}) if extrem else {}
        sim_start = start_tag + timedelta(days=1)
        jahre = []
        for y in range(2009, heute.year):
            nm = f"{y}/{str(y + 1)[2:]}"
            quelle_t = temp if y >= 2018 else alt.get(nm)
            if not quelle_t:
                continue
            djf = [d for d in quelle_t if (d[:4] == str(y) and d[5:7] == "12") or (d[:4] == str(y + 1) and d[5:7] in ("01", "02"))]
            if len(djf) < 80:
                continue
            jahre.append((y, nm, quelle_t))

        def tm_von(y, tq):
            def tm(d):
                sd = d2s(d)
                if sd in fc:
                    return fc[sd]
                jj = y if d.month >= 7 else y + 1
                dd = date(jj, d.month, 28 if (d.month == 2 and d.day == 29) else d.day)
                return tq.get(d2s(dd), normal.get(sd[5:], 5.0))
            return tm

        def wf_von(y):
            def wf(d):
                sd = d2s(d)
                if sd in modell2["fcw"]:
                    return modell2["wetter_tag"](d)
                jj = y if d.month >= 7 else y + 1
                w_a = modell2["strom"]["wind"].get(d2s(date(jj, d.month, 28 if (d.month == 2 and d.day == 29) else d.day)))
                return (w_a[0], w_a[1]) if w_a else modell2["wetter_tag"](d)
            return wf

        cap_k = cap_fn("konstant", hoch, tief)
        vg = (import_ref or {}).get("verbrauch_winter_gwh") or cfg["jahresverbrauch_twh"] / 365.0 * 1000.0

        def lauf(tm, wf, spar=0.0):
            ex = modell2["rest_fn"](tm, wf) if modell2 else None
            return simuliere(sim_start, r0["twh"], r0["kap"], i_sim, tm, bis, fit, cap_k, basis, -vg * spar, ex)

        def noetig(tm, wf, ziel_pct):
            if lauf(tm, wf, 0.0)["verlauf"][-1][1] >= ziel_pct:
                return 0.0
            if lauf(tm, wf, 0.6)["verlauf"][-1][1] < ziel_pct:
                return None
            lo, hi = 0.0, 0.6
            for _ in range(11):
                mid = (lo + hi) / 2
                if lauf(tm, wf, mid)["verlauf"][-1][1] >= ziel_pct:
                    hi = mid
                else:
                    lo = mid
            return round(hi, 3)

        if len(jahre) >= 8:
            lj = []
            for y, nm, tq in jahre:
                tm, wf = tm_von(y, tq), (wf_von(y) if modell2 else None)
                sim = lauf(tm, wf)
                djf_t = [tq[t] for t in tq if (t[:4] == str(y) and t[5:7] == "12") or (t[:4] == str(y + 1) and t[5:7] in ("01", "02"))]
                lj.append({"winter": nm, "mittel_djf_c": round(sum(djf_t) / len(djf_t), 1), "ziel": wert_am(sim["verlauf"], cfg["ziel"]["datum"]), "ende": sim["verlauf"][-1][1],
                           "tiefster": min(v for _, v in sim["verlauf"]), "fehl_twh": sim["fehl_twh"], "unter20": sim["erreicht"].get(20), "leer": sim["erreicht"].get("leer"), "_tm": tm, "_wf": wf, "_v": sim["verlauf"]})

            def pz(werte, q):
                v = sorted(werte)
                return v[int(round(q * (len(v) - 1)))]
            n = len(lj)
            perz = {}
            for k in ("ziel", "ende"):
                vals = [x[k] for x in lj if x[k] is not None]
                perz[k] = {"p10": pz(vals, 0.1), "p50": pz(vals, 0.5), "p90": pz(vals, 0.9), "min": min(vals), "max": max(vals)}
            sortiert = sorted(lj, key=lambda x: x["ende"])
            kalt10 = sortiert[max(0, int(round(0.1 * (n - 1))))]
            med = sortiert[int(round(0.5 * (n - 1)))]
            # Einsparbedarf: Szenarien (ohne Windvariante, wie in den Hauptszenarien) und Wetterjahre
            def noetig_sz(name, ziel_pct):
                def lauf_sz(sp_):
                    exs = extra_fn_fuer(tmaps[name]) if extra_fn_fuer else None
                    return simuliere(sim_start, r0["twh"], r0["kap"], i_sim, tmaps[name], bis, fit, cap_k, basis, -vg * sp_, exs)["verlauf"][-1][1]
                if lauf_sz(0.0) >= ziel_pct:
                    return 0.0
                if lauf_sz(0.6) < ziel_pct:
                    return None
                lo, hi = 0.0, 0.6
                for _ in range(11):
                    mid = (lo + hi) / 2
                    if lauf_sz(mid) >= ziel_pct:
                        hi = mid
                    else:
                        lo = mid
                return round(hi, 3)
            spar = []
            for ziel_pct in (20, 30):
                zeile = {"ziel_prozent": ziel_pct, "normal": noetig_sz("normal", ziel_pct), "kalt": noetig_sz("kalt", ziel_pct),
                         "p10_winter": noetig(kalt10["_tm"], kalt10["_wf"], ziel_pct), "p10_name": kalt10["winter"],
                         "kaeltester": noetig(sortiert[0]["_tm"], sortiert[0]["_wf"], ziel_pct), "kaeltester_name": sortiert[0]["winter"]}
                spar.append(zeile)
            # Unsicherheitsband: Wetterläufe plus Modellfehler (wächst mit dem Horizont), je zweiter Tag
            sig = kal["sigma_neu"] if neu_aktiv else kal["sigma_alt"]
            zq = (-1.645, -1.036, -0.674, -0.385, -0.126, 0.126, 0.385, 0.674, 1.036, 1.645)
            tage_b = [t for t, _ in lj[0]["_v"]]

            def quantile_tag(k):
                vals = sorted(min(100.0, max(0.0, x["_v"][k][1] + z_ * sig * (k + 1))) for x in lj for z_ in zq)
                return [round(vals[int(round(q * (len(vals) - 1)))], 1) for q in (0.1, 0.5, 0.9)]
            b10, b50, b90, btage = [], [], [], []
            for k in range(0, len(tage_b), 2):
                q10, q50, q90 = quantile_tag(k)
                btage.append(tage_b[k])
                b10.append(q10)
                b50.append(q50)
                b90.append(q90)
            band = {"tage": btage, "p10": b10, "p50": b50, "p90": b90, "sigma_pp_je_tag": sig, "wetterjahre": n,
                    "von": lj[0]["winter"], "bis": lj[-1]["winter"]}
            # Bandwerte nach 3/7/14/30 Tagen, damit die Prüfschleife sie später mit dem Ist vergleichen kann
            band["horizonte"] = {str(h): dict(zip(("p10", "p50", "p90"), quantile_tag(h - 1))) for h in (3, 7, 14, 30) if h <= len(tage_b)}
            if cfg["ziel"]["datum"] in tage_b:
                q = quantile_tag(tage_b.index(cfg["ziel"]["datum"]))
                band["ziel"] = {"datum": cfg["ziel"]["datum"], "p10": q[0], "p50": q[1], "p90": q[2]}
            q = quantile_tag(len(tage_b) - 1)
            band["ende"] = {"datum": tage_b[-1], "p10": q[0], "p50": q[1], "p90": q[2]}
            for x in lj:
                x.pop("_tm", None)
                x.pop("_wf", None)
                x.pop("_v", None)
            risiko = {"anzahl": n, "von": lj[0]["winter"] if lj else None, "bis": lj[-1]["winter"] if lj else None, "winter": sorted(lj, key=lambda x: x["ende"]), "perzentile": perz,
                      "anteil_unter30_feb": round(sum(1 for x in lj if x["ziel"] is not None and x["ziel"] < 30) / n, 2),
                      "anteil_unter20_ende": round(sum(1 for x in lj if x["ende"] < 20) / n, 2),
                      "anteil_unter20_irgendwann": round(sum(1 for x in lj if x["tiefster"] < 20) / n, 2),
                      "anteil_fehlmenge": round(sum(1 for x in lj if x["fehl_twh"] > 0.05) / n, 2), "verbrauch_basis_gwh": round(vg), "sparen": spar}
        # Spitzentag: gemessene Leistungsgrenzen gegen Verbrauchsniveaus aus amtlichen Quellen (nicht aus der Modellkurve, die an Extremtagen nicht trägt)
        zuf = (import_ref or {}).get("zufuhr_netto_gesamt") or ((import_ref or {}).get("pipeline_netto") or 0) + ((import_ref or {}).get("lng") or 0)
        vmax = (import_ref or {}).get("verbrauch_spitze_woche_gwh")
        stufen = [(3500, "etwa heutiger Wochenverbrauch (Bundesnetzagentur, Woche 46)"), (4100, "Februar 2025 im Monatsmittel (DVGW)")]
        if vmax:
            stufen.append((round(vmax), "höchstes Wochenmittel 2018 bis 2021 (Bundesnetzagentur)"))
        stufen += [(4700, "Januar im Monatsmittel bei Normaltemperatur (INES-Szenario)"), (5200, "Tagesspitze bei strengem Frost (eigene Annahme, +10 % auf INES)")]
        zeilen = []
        for v_, lab in sorted(stufen):
            bed = v_ - zuf
            zeilen.append({"verbrauch_gwh": v_, "beschreibung": lab, "bedarf_speicher_gwh": round(bed), "reserve_hoch_gwh": round(hoch - bed), "reserve_tief_gwh": round(tief - bed) if tief else None})
        kalte = []
        for t_, v_ in sorted(((t, v) for t, v in temp.items() if t in hist and hist[t].get("w") is not None and t[5:7] in ("11", "12", "01", "02", "03")), key=lambda x: x[1])[:6]:
            kalte.append({"tag": t_, "temp_c": round(v_, 1), "entnahme_gwh": round(hist[t_]["w"]), "fuellstand": round(hist[t_]["full"], 1)})
        mx = max(((t, r_["w"]) for t, r_ in hist.items() if r_.get("w") is not None), key=lambda x: x[1])
        if risiko is None:
            risiko = {}
        risiko["spitzentag"] = {"leistung_hoch_gwh": round(hoch), "leistung_tief_gwh": round(tief) if tief else None, "zufuhr_netto_gwh": round(zuf) if zuf else None,
                                "max_entnahme": {"tag": mx[0], "gwh": round(mx[1])}, "zeilen": zeilen, "kaelteste_tage": kalte,
                                "hinweis": "Speicherbedarf = Verbrauch minus heutige Zufuhr. Reserve = Ausspeicherleistung minus Speicherbedarf. Leistung hoch: beobachteter Höchstwert (99,5 %) bei gut gefüllten Speichern; tief: Höchstwert bei 10 bis 20 % Füllstand (ab 40 % hoch, darunter sinkend, Annahme)."}
    except Exception as e:  # noqa: BLE001
        risiko = {"fehler": f"{type(e).__name__}: {e}"[:200]}
    # Übersicht der Faktoren im Modell
    fakt = []
    if modell2:
        f2, fv2 = modell2["fit"], modell2["fv"]
        eta2 = fv2["eta"]
        def z(x, nk=0):
            return f"{x:+.{nk}f}".replace(".", ",")
        fakt = [
            {"name": "Wochentag und Feiertage", "status": "eingerechnet", "wirkung": f"Gegenüber einem Werktag: Samstag {z(f2['sat'])}, Sonntag {z(f2['sun'])}, Feiertag {z(f2['hol'])} GWh/Tag Entnahme."},
            {"name": "Kältenachwirkung (Vortage)", "status": "eingerechnet", "wirkung": f"Zusätzlich je Heizgradtag der letzten zwei Tage {z(f2['lag'])} GWh/Tag (Gebäude speichern Wärme). Direkt je Heizgradtag {z(f2['b'])}."},
            {"name": "Wind (Auskühlung)", "status": "eingerechnet", "wirkung": f"Je +1 km/h Wind {z(f2['wind'], 1)} GWh/Tag Entnahme, zusätzlich zum Einfluss über die Gaskraftwerke."},
            {"name": "Gaskraftwerke (Kälte, Wind, Sonne)", "status": "eingerechnet", "wirkung": f"Erklärt mit den Kraftwerken {round(f2['r2'] * 100)} % der Schwankung der Entnahme (ohne {round(fit_alt_r2 * 100)} %)."},
        ]
        if fv2["k_kohle"] is not None:
            fakt.append({"name": "Kohle- und Kernkraft", "status": "eingerechnet" if abs(fv2["k_kohle"] * 10 / eta2) >= 5 else "geprüft, kaum Einfluss", "wirkung": f"Je 10 GWh weniger Kohlestrom am Tag etwa {z(-fv2['k_kohle'] * 10 / eta2)} GWh Gas für Strom. Kohlestrom wird auf dem Stand der letzten 7 Tage gehalten, ein Kraftwerksausfall ist nicht vorhergesagt."})
        if fv2["k_preis"] is not None:
            fakt.append({"name": "Strompreis", "status": "eingerechnet" if abs(fv2["k_preis"] * 10 / eta2) >= 5 else "geprüft, kaum Einfluss", "wirkung": f"Je +10 €/MWh Börsenstrompreis etwa {z(fv2['k_preis'] * 10 / eta2)} GWh Gas für Strom. Der Preis wird auf dem Stand der letzten 14 Tage gehalten."})
        if f2["ttf"] is not None:
            fakt.append({"name": "Gaspreis (Preiselastizität)", "status": "eingerechnet", "wirkung": f"Je +10 €/MWh im 30-Tage-Mittel {z(f2['ttf'] * 10)} GWh/Tag Entnahme. Der Preis wird auf dem heutigen Stand gehalten."})
        elif modell2.get("ttf_geprueft") is not None:
            fakt.append({"name": "Gaspreis (Preiselastizität)", "status": "geprüft, nicht eingerechnet", "wirkung": f"In den Daten seit 2018 ergibt sich ein unplausibler Zusammenhang (höherer Preis, mehr Entnahme: {z(modell2['ttf_geprueft'] * 10)} GWh/Tag je +10 €/MWh), das ist eine Scheinkorrelation mit den Krisenjahren. Ein dämpfender Preiseffekt auf den Verbrauch ist plausibel, aber aus diesen Daten nicht belegbar."})
        if f2.get("jan"):
            fakt.append({"name": "Hochwinter (Januar)", "status": "eingerechnet", "wirkung": f"Um Mitte Januar {z(f2['jan'])} GWh/Tag zusätzlich zum Einfluss von Kälte, Wind und Kalender (in allen Wintern seit 2021 beobachtet)."})
        if nach_n:
            if neu_aktiv:
                fakt.append({"name": "Nachführung an die letzten Tage", "status": "eingerechnet", "wirkung": f"Der Netto-Abfluss lag in den letzten {nach_n} Tagen im Mittel {z(nach_wert / nach_faktor)} GWh/Tag {'über' if nach_wert >= 0 else 'unter'} der Modellrechnung. Die Hälfte davon ({z(nach_wert)} GWh/Tag) wird auf die Vorschau übertragen und klingt über 4 Wochen ab."})
            else:
                fakt.append({"name": "Nachführung an die letzten Tage", "status": "eingerechnet", "wirkung": f"Die tatsächliche Entnahme lag in den letzten {nach_n} Tagen im Mittel {z(nach_wert)} GWh/Tag {'über' if nach_wert >= 0 else 'unter'} der Modellrechnung. Diese Abweichung wird auf die Vorschau übertragen und klingt über 4 Wochen ab, damit Änderungen bei Importen oder Verhalten schneller durchschlagen."})
        if neu_aktiv:
            fakt.append({"name": "Konjunktur und Heizverhalten", "status": "eingerechnet", "wirkung": "Geschätzt wird der Netto-Abfluss (Entnahme minus Einspeicherung) aus allen Wintern seit 2018 mit gleichem Gewicht."})
        else:
            fakt.append({"name": "Konjunktur und Heizverhalten", "status": "eingerechnet", "wirkung": "Jüngere Winter zählen stärker (Gewicht 0,7 je Winter zurück), damit das sparsamere Verhalten nach 2022 stärker durchschlägt."})
    if analog and analog.get("winter"):
        fakt.append({"name": "Wetterläufe der Vorjahre", "status": "eingerechnet", "wirkung": f"Die Wetterabläufe von {analog['anzahl']} Wintern seit 2018 werden ab Ende der Vorhersage durchgerechnet. Füllstand am 1. Februar: {round(analog['ziel']['min'])} bis {round(analog['ziel']['max'])} %."})
    # Ampel: Grün = Prognose 1.2. über 30 %, Gelb = 15 bis 30 %, Rot = unter 15 % oder Szenario kalt läuft vor dem 1.4. leer
    ampel = None
    try:
        zt = cfg["ziel"]["datum"]
        prog = szen["normal"]["konstant"]["fuellstand_ziel_tag"]
        quelle_p = "Prognose (Szenario normal)"
        if prog is None:
            prog = hist[zt]["full"] if zt in hist else r0["full"]
            quelle_p = "tatsächlicher Füllstand" if zt in hist else "aktueller Füllstand"
        ztxt = f"{int(zt[8:10])}.{int(zt[5:7])}."
        kalt_leer = szen["kalt"]["konstant"]["erreicht"].get("leer")
        if prog < 15:
            ampel = {"stufe": "rot", "grund": f"{quelle_p} für den {ztxt}: {prog:.1f} %, unter 15 %."}
        elif kalt_leer:
            ampel = {"stufe": "rot", "grund": f"Im Szenario kalt sind die Speicher am {int(kalt_leer[8:10])}.{int(kalt_leer[5:7])}. leer, also vor dem 1.4. ({quelle_p} für den {ztxt}: {prog:.1f} %)."}
        elif prog <= 30:
            ampel = {"stufe": "gelb", "grund": f"{quelle_p} für den {ztxt}: {prog:.1f} %, zwischen 15 und 30 %."}
        else:
            ampel = {"stufe": "gruen", "grund": f"{quelle_p} für den {ztxt}: {prog:.1f} %, über 30 %."}
        ampel.update({"prognose_ziel_prozent": round(prog, 1), "ziel_datum": zt, "kalt_leer_am": kalt_leer,
                      "regel": "Grün: Prognose am Zieltag über 30 %. Gelb: 15 bis 30 %. Rot: unter 15 % oder Szenario kalt erreicht 0 % vor dem 1.4."})
    except Exception as e:  # noqa: BLE001
        ampel = {"stufe": None, "grund": f"nicht berechenbar ({type(e).__name__})"}
    modell_info = {"variante": "netto" if neu_aktiv else "alt", "umschaltung": "1.12. bis 31.3. Netto-Modell, sonst bisheriges Modell",
                   "nachfuehrung_tage": nach_tage if nach_n else 0, "nachfuehrung_faktor": nach_faktor, "sigma_pp_je_tag": kal["sigma_neu"] if neu_aktiv else kal["sigma_alt"], "entnahme_faktor": kal["faktor"]}
    kontext = {"fit": fit, "tmaps": tmaps, "start": start_sim, "bis": bis, "basis": basis}
    ergebnis = {
        "ausgangslage": {"gastag": stand_tag, "fuellstand_prozent": round(r0["full"], 1), "gas_twh": round(r0["twh"], 1), "kapazitaet_twh": round(r0["kap"], 1),
                         "einspeicherung_7t_gwh": round(i_tag, 1), "wetter_bis": fc_ende},
        "modell": {"a_gwh": round(fit["a"], 1), "b_gwh_je_grad": round(fit["b"], 1), "r2": round(fit["r2"], 2), "tage": fit["n"], "heizgrenze_c": basis,
                   "leistung_hoch_gwh": round(hoch), "leistung_tief_gwh": round(tief) if tief else None},
        "szenarien": szen,
        "vorjahre": vor, "vorjahr_verlauf": vorjahr_verlauf,
        "rueckrechnung": rr, "rueckrechnung_mittlerer_fehler_pp": round(sum(fehler) / len(fehler), 1) if fehler else None,
        "ampel": ampel, "band": band, "modell_variante": modell_info,
        "ziel": cfg["ziel"], "einspeicherung": einsp, "analog": analog, "extremwinter": extrem_res, "risiko": risiko, "faktoren_modell": fakt, "einfaches_modell": einfach, "nachfuehrung": {"abweichung_gwh": round(nach_wert), "tage": nach_n}, "importausfall": empf, "sparen": sparen, "verstromung": verstr, "importe_ref": {"pipeline_netto": pn, "lng": lg, "norwegen": nor, "quelle": (import_ref or {}).get("quelle_import"), "verbrauch_winter_gwh": (import_ref or {}).get("verbrauch_winter_gwh")},
        "ohne_importe": {"jahresverbrauch_twh": cfg["jahresverbrauch_twh"], "quelle": cfg.get("jahresverbrauch_quelle"), "verbrauch_tag_twh": round(verbrauch_tag, 2),
                         "tage": round(r0["twh"] / verbrauch_tag)},
    }
    return ergebnis, kontext
