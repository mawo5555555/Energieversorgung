"""Prüfschleife für die Gasspeicher-Vorhersage. Läuft im GitHub-Job nach dem Datenabruf, ohne fremde Hilfe.

Täglich:       frühere Vorhersagen (data/prognose_verlauf.json) gegen den Ist-Füllstand (data/agsi_historie.json)
               auswerten und das Ergebnis mit Verlauf in data/pruefschleife.json ablegen.
Alle 14 Tage:  eng begrenzt nachstellen (data/kalibrierung.json, modell.py liest sie):
               - Breite des Unsicherheitsbands (Sigma) nach der Trefferquote (Soll 80 %),
               - Korrekturfaktor für die Entnahme, nur wenn die Abweichung deutlich und wiederholt ist und
                 die Rückrechnung dadurch nicht schlechter wird.
"unabhängige Vergleiche" = Vorhersagen, deren 3-Tage-Zeiträume sich nicht überschneiden.
Nur Standardbibliothek. lauf() wirft nie, damit der Datenabruf nicht stehen bleibt.
"""
import json
import os
import sys
from datetime import date, datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import modell  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HORIZONTE = (3, 7, 14, 30)
MODELL_AB = 11
ABSTAND_TAGE = 14
MIN_UNABHAENGIG = 14
SOLL_QUOTE, QUOTE_UNTEN, QUOTE_OBEN = 0.80, 0.75, 0.85
SIGMA_SCHRITT = 0.10
FAKTOR_SCHRITT = 0.03
MAE7_GRENZE = 1.5


def lies(ordner, name, standard=None):
    try:
        with open(os.path.join(ordner, name), encoding="utf-8") as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return standard


def schreibe(ordner, name, obj):
    pfad = os.path.join(ordner, name)
    with open(pfad + ".tmp", "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=1)
        f.write("\n")
    os.replace(pfad + ".tmp", pfad)


def tag(s):
    return date.fromisoformat(s)


def im_pfad(pfad, ziel):
    """Vorhersagewert am Zieltag; die gespeicherten Pfade haben nur jeden zweiten Tag, dazwischen linear."""
    vor = None
    for t, v in pfad or []:
        if t == ziel:
            return v
        if t > ziel:
            if vor is None:
                return None
            a, b = tag(vor[0]), tag(t)
            return vor[1] + (v - vor[1]) * (tag(ziel) - a).days / (b - a).days
        vor = (t, v)
    return None


def vergleiche(eintraege, ist):
    """Alle auswertbaren Paare (Vorhersage, Ist). ist: {tag: Füllstand %}."""
    aus = []
    for e in eintraege:
        try:
            start = e["tag"]
            for h in HORIZONTE:
                ziel = (tag(start) + timedelta(days=h)).isoformat()
                if ziel not in ist:
                    continue
                hz = (e.get("h") or {}).get(str(h)) or {}
                wert = hz.get("p") if hz.get("p") is not None else im_pfad(e.get("pfad14"), ziel)
                if wert is None:
                    continue
                v = {"tag": start, "h": h, "fehler": wert - ist[ziel], "abfluss": ist.get(start, e.get("fuellstand", ist[ziel])) - ist[ziel],
                     "neu": (e.get("version") or 0) >= MODELL_AB}
                if hz.get("p10") is not None and hz.get("p90") is not None:
                    # halbe Rundungsstufe Spielraum: Vorhersagen sind auf 0,1 gerundet
                    v["treffer"] = hz["p10"] - 0.05 <= ist[ziel] <= hz["p90"] + 0.05
                aus.append(v)
        except (KeyError, TypeError, ValueError):
            continue
    return aus


def unabhaengig(liste, abstand=3):
    n, letzter = 0, None
    for t in sorted({v["tag"] for v in liste}):
        if letzter is None or (tag(t) - letzter).days >= abstand:
            n, letzter = n + 1, tag(t)
    return n


def kennzahlen(liste):
    if not liste:
        return {"n": 0, "mae": None, "bias": None, "unabhaengig": 0, "trefferquote": None, "treffer_n": 0}
    h = liste[0]["h"]
    t = [v["treffer"] for v in liste if "treffer" in v]
    return {"n": len(liste), "mae": round(sum(abs(v["fehler"]) for v in liste) / len(liste), 2), "bias": round(sum(v["fehler"] for v in liste) / len(liste), 2),
            "unabhaengig": unabhaengig(liste, h), "trefferquote": round(sum(t) / len(t), 3) if t else None, "treffer_n": len(t)}


def klemme(x, unten, oben):
    return max(unten, min(oben, x))


def rueckrechnung_fehler(ordner, heute):
    """Liefert fn(faktor) -> mittlerer Fehler (7/14/30 Tage) der Rückrechnung je ausgelassenem Winter, oder None ohne Daten."""
    agsi, temp, gas, wind = (lies(ordner, n) for n in ("agsi_historie.json", "temp_historie.json", "erdgasstrom_historie.json", "wind_historie.json"))
    if not (agsi and temp and gas and wind):
        return None
    hist = {t: {"full": z[0], "i": z[1], "w": z[2], "twh": z[3], "kap": z[4]} for t, z in agsi["tage"].items()}
    cfg = lies(os.path.join(ROOT, "config"), "modell.json", {}) or {}
    strom = {"eta": cfg.get("wirkungsgrad_gaskraftwerke", 0.5), "gas_mwh": gas["tage"], "wind": wind["tage"]}

    def fehler(faktor):
        r = modell.rueckrechnung_lowo(hist, temp["tage"], strom, cfg.get("heizgrenze_c", 15), modell.neues_modell_aktiv(heute),
                                      horizonte=(7, 14, 30), faktor=faktor)["vorhersage14"]
        w = [r[h]["mae"] for h in ("7", "14", "30") if h in r]
        return sum(w) / len(w) if len(w) == 3 else None
    return fehler


def nachstellen(kal, vgl, heute, backtest):
    """Eine Justierprüfung. Verändert kal und gibt den Protokolleintrag der Prüfung zurück."""
    aktiv = "sigma_neu" if modell.neues_modell_aktiv(heute) else "sigma_alt"
    ab = (heute - timedelta(days=60)).isoformat()
    neu = [v for v in vgl if v["neu"] and v["tag"] >= ab]
    n_unabh = unabhaengig([v for v in vgl if v["neu"] and v["h"] == 3])
    pruefung = {"datum": heute.isoformat(), "unabhaengig": n_unabh, "mae7": None, "bias7": None, "trefferquote": None, "ergebnis": []}
    sieben = [v for v in neu if v["h"] == 7 and v["tag"] >= (kal.get("faktor_seit") or "")]
    if sieben:
        k = kennzahlen(sieben)
        pruefung.update(mae7=k["mae"], bias7=k["bias"])
    band = [v for v in neu if "treffer" in v and v["tag"] >= (kal.get("sigma_seit") or "")]
    if band:
        pruefung["trefferquote"] = round(sum(v["treffer"] for v in band) / len(band), 3)
    vorige = kal["pruefungen"][-1] if kal["pruefungen"] else None

    def aendern(was, alt, wert, grund):
        kal[was] = wert
        kal["protokoll"] = (kal["protokoll"] + [{"datum": heute.isoformat(), "was": was, "alt": alt, "neu": wert, "grund": grund}])[-100:]
        pruefung["ergebnis"].append(f"{was}: {alt} auf {wert}")

    if n_unabh < MIN_UNABHAENGIG:
        pruefung["ergebnis"].append(f"keine Änderung: erst {n_unabh} von {MIN_UNABHAENGIG} unabhängigen Vergleichen")
        return pruefung
    # 1) Bandbreite
    q = pruefung["trefferquote"]
    if q is not None and unabhaengig(band) >= MIN_UNABHAENGIG // 2 and not QUOTE_UNTEN <= q <= QUOTE_OBEN:
        alt = kal[aktiv]
        wert = round(klemme(alt * (1 + (SIGMA_SCHRITT if q < SOLL_QUOTE else -SIGMA_SCHRITT)), *modell.SIGMA_GRENZEN), 4)
        # Runden darf den Schritt nicht über 10 % heben
        wert = klemme(wert, alt * (1 - SIGMA_SCHRITT), alt * (1 + SIGMA_SCHRITT))
        if abs(wert - alt) > 1e-9:
            aendern(aktiv, alt, wert, f"Trefferquote des Bands {round(q * 100)} % (Soll 80 %)")
            kal["sigma_seit"] = heute.isoformat()
    # 2) Entnahmefaktor
    mae, bias = pruefung["mae7"], pruefung["bias7"]
    gleich = bool(vorige and vorige.get("bias7") and bias and vorige["bias7"] * bias > 0)
    if mae is None or mae <= MAE7_GRENZE:
        pruefung["ergebnis"].append("Entnahme unverändert: Fehler nach 7 Tagen nicht über 1,5 Punkten")
    elif not gleich:
        pruefung["ergebnis"].append("Entnahme unverändert: Richtung noch nicht in zwei Prüfungen gleich")
    else:
        abfluss = sum(v["abfluss"] for v in sieben) / len(sieben)
        if abfluss <= 0.3:
            pruefung["ergebnis"].append("Entnahme unverändert: kaum Abfluss in diesem Zeitraum")
        else:
            # bias > 0: Vorhersage lag zu hoch, die Speicher leerten sich schneller als gedacht -> mehr Entnahme
            schritt = klemme(0.5 * bias / abfluss, -FAKTOR_SCHRITT, FAKTOR_SCHRITT)
            alt = kal["faktor"]
            wert = klemme(round(alt * (1 + schritt), 4), alt * (1 - FAKTOR_SCHRITT), alt * (1 + FAKTOR_SCHRITT))
            wert = klemme(wert, *modell.FAKTOR_GRENZEN)
            if abs(wert - alt) < 1e-9:
                pruefung["ergebnis"].append("Entnahme unverändert: Grenze 0,90 bis 1,10 erreicht")
            else:
                f_alt = backtest(alt) if backtest else None
                f_neu = backtest(wert) if backtest else None
                if f_alt is None or f_neu is None:
                    pruefung["ergebnis"].append("Entnahme unverändert: Rückrechnung nicht möglich")
                elif f_neu > f_alt + 1e-9:
                    pruefung["ergebnis"].append(f"Faktor {wert} verworfen: Rückrechnung schlechter ({f_neu:.2f} statt {f_alt:.2f} Punkte)")
                else:
                    aendern("faktor", alt, wert, f"7-Tage-Fehler {mae} Punkte, Richtung zweimal gleich; Rückrechnung {f_alt:.2f} auf {f_neu:.2f}")
                    kal["faktor_seit"] = heute.isoformat()
    if not pruefung["ergebnis"]:
        pruefung["ergebnis"].append("keine Änderung nötig")
    return pruefung


def auswerten(ordner, heute, backtest=None):
    eintraege = (lies(ordner, "prognose_verlauf.json", {}) or {}).get("eintraege") or []
    agsi = (lies(ordner, "agsi_historie.json", {}) or {}).get("tage") or {}
    ist = {t: z[0] for t, z in agsi.items() if z and z[0] is not None}
    alt = lies(ordner, "pruefschleife.json", {}) or {}
    kal = modell.lade_kalibrierung(os.path.join(ordner, "kalibrierung.json"))
    if not kal.get("naechste_pruefung"):
        kal["naechste_pruefung"] = (heute + timedelta(days=ABSTAND_TAGE)).isoformat()
    vgl = vergleiche(eintraege, ist)
    if heute.isoformat() >= kal["naechste_pruefung"]:
        if backtest is None:
            backtest = rueckrechnung_fehler(ordner, heute)
        p = nachstellen(kal, vgl, heute, backtest)
        kal["pruefungen"] = (kal["pruefungen"] + [p])[-30:]
        kal["naechste_pruefung"] = (heute + timedelta(days=ABSTAND_TAGE)).isoformat()
    je = {str(h): kennzahlen([v for v in vgl if v["h"] == h]) for h in HORIZONTE}
    je_neu = {str(h): kennzahlen([v for v in vgl if v["h"] == h and v["neu"]]) for h in HORIZONTE}
    treffer = [v["treffer"] for v in vgl if "treffer" in v and v["neu"]]
    punkt = {"datum": heute.isoformat(), "mae3": je_neu["3"]["mae"], "mae7": je_neu["7"]["mae"], "bias7": je_neu["7"]["bias"],
             "trefferquote": round(sum(treffer) / len(treffer), 3) if treffer else None, "n": sum(k["n"] for k in je_neu.values())}
    verlauf = [p for p in alt.get("verlauf", []) if p.get("datum") != punkt["datum"]] + [punkt]
    kal["stand"] = heute.isoformat()
    schreibe(ordner, "kalibrierung.json", kal)
    schreibe(ordner, "pruefschleife.json", {
        "stand": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "datum": heute.isoformat(),
        "einheit": "Prozentpunkte Füllstand, Vorhersage minus Ist (plus = zu optimistisch)",
        "alle": je, "seit_modell_11": je_neu,
        "band": {"trefferquote": punkt["trefferquote"], "n": len(treffer), "soll": SOLL_QUOTE},
        "unabhaengig": unabhaengig([v for v in vgl if v["neu"] and v["h"] == 3]), "noetig": MIN_UNABHAENGIG,
        "naechste_pruefung": kal["naechste_pruefung"], "verlauf": verlauf[-400:]})


def lauf(ordner, heute=None, backtest=None, immer=False):
    """Einmal täglich. Fehler werden nur gemeldet."""
    try:
        heute = heute or datetime.now(timezone.utc).date()
        if not immer and (lies(ordner, "pruefschleife.json", {}) or {}).get("datum") == heute.isoformat():
            return False
        auswerten(ordner, heute, backtest)
        print("ok   pruefschleife")
        return True
    except Exception as e:  # noqa: BLE001
        print("FEHL pruefschleife", type(e).__name__, e, file=sys.stderr)
        return False


if __name__ == "__main__":
    lauf(os.path.join(ROOT, "data"), immer=True)
