"""Was aus den Suchtreffern schon in der 3D-Bibliothek liegt."""
import re

import browser
import dateien


def _worte(text):
    """Titel ohne Zusätze der Modellseiten („… - Free 3D Print Model - MakerWorld“)."""
    text = re.split(r"(?i)\s*\|\s*| - free | - download| by [^|]+\| ", text)[0]
    return dateien.woerter(text) - {"free", "download", "model", "stl", "3mf", "print", "printables", "makerworld"}


def pruefen(teile):
    """{url: {datei, ordner, sicher}} – sicher bei gleichem Modell-Link, sonst nur gleicher Name."""
    produkte = [p for p in dateien.liste()["produkte"] if p["dateien"]]
    links = {browser._modell(p["quelle"]): p for p in produkte if p["quelle"]}
    namen = [(dateien.woerter(p["name"]), p) for p in produkte]
    erg = {}
    nach_ordner = {f"{p['kategorie']}/{p['name']}": p for p in produkte}
    for t in teile:
        p = nach_ordner.get(t.get("stl"))
        if p:  # von Hand zugewiesen
            erg["teil:" + t["id"]] = {"datei": f"{t['stl']}/{p['bild'] or p['dateien'][0]}", "ordner": t["stl"], "sicher": True}
        eintraege = [x for s in t["such"].values() for x in s["treffer"]] + t["ablage"]
        for x in eintraege:
            url, sicher = x["url"], True
            p = links.get(browser._modell(url))
            if not p:
                w, sicher = _worte(x["titel"]), False
                p = next((p for pw, p in namen if len(pw) >= 3 and len(w & pw) / max(len(w), len(pw)) >= 0.8), None)
            if p:
                datei = p["bild"] or p["dateien"][0]
                erg[url] = {"datei": f"{p['kategorie']}/{p['name']}/{datei}", "ordner": f"{p['kategorie']}/{p['name']}", "sicher": sicher}
    return erg
