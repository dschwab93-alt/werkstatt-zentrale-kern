"""Schlagwörter, Favoriten, Druckhistorie (Moonraker) und doppelte Dateien zur 3D-Bibliothek."""
import hashlib
import json
import re
import urllib.request
from pathlib import Path

import dateien

DRUCKER = {"Drucker1": "http://192.0.2.33:7125", "Drucker2": "http://192.0.2.24:7125"}
OFT = 2  # ab so vielen fertigen Drucken gilt ein Modell als „oft gedruckt“


def laden(datei):
    try:
        return json.loads(datei.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def setzen(datei, rel, tags=None, favorit=None, drucken=None):
    d = laden(datei)
    e = d.setdefault(rel, {"tags": [], "favorit": False})
    if tags is not None:
        e["tags"] = sorted({t.strip() for t in tags if t.strip()}, key=str.lower)
    if favorit is not None:
        e["favorit"] = bool(favorit)
    if drucken is not None:
        e["drucken"] = bool(drucken)
    if not e["tags"] and not e["favorit"] and not e.get("drucken"):
        del d[rel]
    datei.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    return d


def umziehen(datei, alt, neu):
    d = laden(datei)
    if alt != neu and alt in d:
        d[neu] = d.pop(alt)
        datei.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")


def _kurz(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def _jobs():
    for drucker, basis in DRUCKER.items():
        try:
            with urllib.request.urlopen(f"{basis}/server/history/list?limit=1000", timeout=5) as r:
                for j in json.load(r)["result"]["jobs"]:
                    yield drucker, j
        except (OSError, ValueError, KeyError):
            continue  # Drucker aus: dann ohne dessen Historie


def drucke():
    """{"Kategorie/Produkt": {fertig, fehl, zuletzt, drucker, oft}} über den Dateinamen der G-Code-Dateien."""
    namen = {}
    for p in dateien.liste()["produkte"]:
        rel = f"{p['kategorie']}/{p['name']}"
        for n in [p["name"], *(Path(d).stem for d in p["dateien"])]:
            if len(_kurz(n)) >= 5:  # kurze Namen wie „lid“ träfen alles Mögliche
                namen[_kurz(n)] = rel
    erg = {}
    for drucker, j in _jobs():
        stamm = re.sub(r"_[A-Z][A-Z0-9+\-]*_(\d+d)?(\d+h)?\d+[ms](\d+s)?$", "", Path(j.get("filename", "")).stem)
        rel = namen.get(_kurz(stamm))
        if not rel:
            continue
        e = erg.setdefault(rel, {"fertig": 0, "fehl": 0, "zuletzt": 0, "drucker": [], "oft": False})
        e["fertig" if j.get("status") == "completed" else "fehl"] += 1
        e["zuletzt"] = max(e["zuletzt"], int(j.get("start_time") or 0))
        if drucker not in e["drucker"]:
            e["drucker"].append(drucker)
        e["oft"] = e["fertig"] >= OFT
    return erg


def doppelt():
    """Gruppen inhaltsgleicher Dateien in der Bibliothek (Pfade relativ)."""
    nach_groesse = {}
    for p in dateien.liste()["produkte"]:
        for d in p["dateien"]:
            rel = f"{p['kategorie']}/{p['name']}/{d}"
            if d.lower().endswith((".stl", ".3mf")):
                nach_groesse.setdefault((dateien.WURZEL / rel).stat().st_size, []).append(rel)
    gruppen = {}
    for groesse, liste in nach_groesse.items():
        if len(liste) > 1:
            for rel in liste:
                gruppen.setdefault(hashlib.sha256((dateien.WURZEL / rel).read_bytes()).hexdigest(), []).append(rel)
    return [sorted(g) for g in gruppen.values() if len(g) > 1]
