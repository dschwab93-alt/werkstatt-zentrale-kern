"""Reiter „Projekte“: Werkstattprojekte mit Teileliste und Suche nach Druckdateien, Anleitungen, Code, Kaufteilen."""
import boxstl
import io
import json
import os
import re
import threading
import time
import urllib.parse
import uuid
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import vorhaben_bestand as bestandteil
import vorhaben_netz as netz
import vorhaben_ordner as ordnerteil
import dateien
import intern

PROJEKTE = Path("C:/Werkstatt")
ARTEN = ("druck", "anleitung", "code", "kauf")
MODELLSEITEN = ("makerworld.com", "thingiverse.com", "thangs.com", "cults3d.com")
_sperre = threading.RLock()


# ---------- Ablage ----------
def _laden(merk):
    try:
        daten = json.loads(merk.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {"projekte": []}
    gesehen, doppelt = set(), False
    for eintrag in (e for p in daten["projekte"] for e in (p, *p["teile"])):
        if eintrag["id"] in gesehen:
            eintrag["id"], doppelt = _kennung(), True
        gesehen.add(eintrag["id"])
    if doppelt:
        _speichern(merk, daten)
    return daten


def _speichern(merk, daten):
    neu = merk.with_suffix(".tmp")
    neu.write_text(json.dumps(daten, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(neu, merk)


def _projekt(daten, pid):
    return next(p for p in daten["projekte"] if p["id"] == pid)


def _teil(daten, pid, tid):
    return next(t for t in _projekt(daten, pid)["teile"] if t["id"] == tid)


def _kennung():
    return uuid.uuid4().hex[:12]  # die Uhr ist zu grob: Teile aus einer Schleife bekämen dieselbe Kennung


def liste(merk):
    with _sperre:
        return _laden(merk)


def _neues_projekt(name, ordner=""):
    return {"id": _kennung(), "name": name, "ordner": ordner, "erledigt": False, "teile": []}


def neu(merk, name):
    if not name.strip():
        raise ValueError("Name fehlt")
    with _sperre:
        d = _laden(merk)
        d["projekte"].append(_neues_projekt(name.strip()[:80]))
        _speichern(merk, d)
    return d


def einlesen(merk):
    """Projektordner mit PROJEKT.md übernehmen; die Dateien werden nur gelesen."""
    with _sperre:
        d = _laden(merk)
        da = {p["ordner"] for p in d["projekte"]}
        for f in sorted(PROJEKTE.glob("*/PROJEKT.md")):
            if str(f.parent) in da or f.parent.name.startswith(("_", ".")):
                continue
            name = re.sub(r"^\d+\w?[-_ ]+", "", f.parent.name)
            d["projekte"].append(_neues_projekt(name, str(f.parent)))
        for p in d["projekte"]:  # Stückliste der Checkliste einmal übernehmen
            if p["ordner"] and not p.get("stueckliste"):
                neue = ordnerteil.stueckliste(Path(p["ordner"]))
                if neue:
                    p["stueckliste"] = True
                    p["teile"] += [{"id": _kennung(), "erledigt": False, "ablage": [], "begriff": "", **t} for t in neue]
            elif p["ordner"]:  # Anzahl und Preis nachtragen
                neue = {t["name"][:4]: t for t in ordnerteil.stueckliste(Path(p["ordner"]))}
                for t in p["teile"]:
                    for k in ("anz", "einzel"):
                        if t["name"][:4] in neue:
                            t.setdefault(k, neue[t["name"][:4]][k])
        _speichern(merk, d)
    return d


def haken(merk, pid, erledigt, tid=""):
    with _sperre:
        d = _laden(merk)
        (_teil(d, pid, tid) if tid else _projekt(d, pid))["erledigt"] = bool(erledigt)
        _speichern(merk, d)
    return d


def teil(merk, pid, name, masse="", begriff="", tid=""):
    if not name.strip():
        raise ValueError("Name fehlt")
    werte = {"name": name.strip()[:80], "masse": masse.strip()[:60], "begriff": begriff.strip()[:80]}
    with _sperre:
        d = _laden(merk)
        if tid:
            _teil(d, pid, tid).update(werte)
        else:
            _projekt(d, pid)["teile"].append({"id": _kennung(), "erledigt": False, "such": {}, "ablage": [], **werte})
        _speichern(merk, d)
    return d


def selbst(merk, pid, tid, an=True):
    """Teil wird selbst gedruckt statt gekauft: es erscheint im Reiter „Vorschläge“."""
    with _sperre:
        d = _laden(merk)
        _teil(d, pid, tid)["selbst"] = bool(an)
        _speichern(merk, d)
    return d


def teilweg(merk, pid, tid):
    with _sperre:
        d = _laden(merk)
        p = _projekt(d, pid)
        p["teile"] = [t for t in p["teile"] if t["id"] != tid]
        _speichern(merk, d)
    return d


# ---------- Suche ----------
def _web(mcp, frage, art, seiten=()):
    treffer = []
    for r in netz.websuche(mcp, frage, 10):
        url = str(r.get("url", ""))
        host = (urllib.parse.urlsplit(url).hostname or "").removeprefix("www.")
        if not url.startswith(("http://", "https://")) or (seiten and not any(host == s or host.endswith("." + s) for s in seiten)):
            continue
        t = {"titel": str(r.get("title") or host)[:140], "url": url, "quelle": host, "lizenz": "", "bild": ""}
        if art == "kauf":
            m = re.search(r"(\d{1,4}(?:[.,]\d{2}))\s?(?:€|EUR)|(?:€|EUR)\s?(\d{1,4}(?:[.,]\d{2}))", str(r.get("content", "")))
            t["preis"] = f"{(m[1] or m[2]).replace('.', ',')} €" if m else ""
        treffer.append(t)
    return treffer


# Feste Suchbegriffe für Kisten: die Übersetzung des Namens fand nur „open box“.
KISTEN = (("Box offen", "open front storage bin"), ("Sortierbox", "drawer organizer bin"), ("Deckel fuer", "storage box lid"),
          ("Besteckkasten", "cutlery tray"), ("Tragebox", "storage caddy with handles"), ("Box", "storage box"))


def _zahlen(text):
    m = re.search(r"(\d{2,3})\s*[x×*]\s*(\d{2,3})(?:\s*[x×*]\s*(\d{2,3}))?", text or "")
    return [int(z) for z in m.groups() if z] if m else []


def passend(titel, masse):
    """True/False, wenn der Titel Maße nennt (passen ±20 %), sonst None."""
    soll, ist = _zahlen(masse), _zahlen(titel)
    if not soll or not ist:
        return None
    frei = list(soll)
    for z in ist:
        nah = next((s for s in frei if abs(z - s) <= s * 0.2), None)
        if nah is None:
            return False
        frei.remove(nah)
    return True


def suchen(merk, pid, tid, art):
    if art not in ARTEN:
        raise ValueError("Unbekannte Suchart")
    t = _teil(liste(merk), pid, tid)
    mcp = netz.Mcp()
    name, masse, begriff = re.sub(r"^\d-\d\d\s+", "", t["name"]), t["masse"], t["begriff"]
    if art == "druck":
        wort = begriff or next((w for k, w in KISTEN if k in name), None) or netz.englisch(mcp, name)
        groesse = "x".join(str(z) for z in _zahlen(masse))
        treffer = netz.printables(f"{wort} {groesse}".strip()) + netz.printables(wort, 30)
        treffer += _web(mcp, f"{wort} {groesse} mm 3D print STL makerworld thingiverse", art, MODELLSEITEN)[:8]
        # Falsche Maße raus, passende zuerst; jede Adresse nur einmal.
        einmal = {x["url"]: {**x, "passt": passend(x["titel"], masse)} for x in treffer}
        treffer = sorted((x for x in einmal.values() if x["passt"] is not False), key=lambda x: x["passt"] is not True)[:16]
    else:
        wort = begriff or name
        frage = {"anleitung": f"{wort} {masse} Anleitung selber bauen",
                 "code": f"{wort} Schaltplan Code ESP32 Arduino GitHub",
                 "kauf": f"{wort} {masse} kaufen Preis Euro"}[art]
        treffer = _web(mcp, frage, art)[:8]
    ohne = [x for x in treffer if not x["bild"]]
    with ThreadPoolExecutor(6) as pool:
        for x, bild in zip(ohne, pool.map(netz.vorschaubild, [x["url"] for x in ohne])):
            x["bild"] = bild
    with _sperre:
        d = _laden(merk)
        _teil(d, pid, tid)["such"][art] = {"stand": time.strftime("%d.%m.%Y %H:%M"), "wort": wort, "treffer": treffer}
        _speichern(merk, d)
    return d


# ---------- Auswahl ablegen ----------
def _ordner(merk, p):
    if p["ordner"] and Path(p["ordner"]).is_dir():
        return Path(p["ordner"])
    ordner = merk.parent / "vorhaben" / dateien.sauber(p["name"])
    ordner.mkdir(parents=True, exist_ok=True)
    return ordner


def _in_bibliothek(treffer, name, daten):
    """Direkt verlinkte STL/3MF/ZIP-Datei in die 3D-Bibliothek einsortieren."""
    info = {"url": treffer["url"], "titel": treffer["titel"], "lizenz": treffer.get("lizenz", "")}
    erg = dateien.eingang(name, daten, "", info)
    kat, produkt = erg["kategorie"] or "Werkstatt", erg["produkt"] or dateien.sauber(treffer["titel"])
    dateien.ablegen(erg["id"], kat, produkt)
    return f"3D-Bibliothek: {kat}/{produkt}"


def waehlen(merk, pid, tid, art, url):
    """Nur Treffer aus der gespeicherten Suche. Gibt an, ob die Modellseite geöffnet werden muss."""
    d = liste(merk)
    t = _teil(d, pid, tid)
    treffer = next((x for x in t["such"].get(art, {}).get("treffer", []) if x["url"] == url), None)
    if not treffer:
        raise ValueError("Treffer nicht mehr vorhanden, bitte neu suchen")
    pfad = urllib.parse.urlsplit(url).path
    endung = os.path.splitext(pfad)[1].lower()
    name = dateien.sauber(Path(urllib.parse.unquote(pfad)).stem) + endung
    ordner, ziel, seite = _ordner(merk, _projekt(d, pid)), "gemerkt", ""
    if art == "druck" and endung in (".stl", ".3mf", ".zip"):
        daten = netz.holen(url, 90_000_000, 60)
        if len(daten) > 90_000_000:
            raise ValueError("Datei über 90 MB")
        ziel = _in_bibliothek(treffer, name, daten)
    elif art == "druck":
        ziel, seite = "Modellseite geöffnet – Download dort landet in der 3D-Bibliothek", url
    elif art != "kauf" and endung in (".pdf", ".zip", ".ino", ".yaml"):
        daten = netz.holen(url, 30_000_000, 60)
        if len(daten) > 30_000_000:
            raise ValueError("Datei über 30 MB")
        frei = ordner / "Recherche" / name
        frei.parent.mkdir(exist_ok=True)
        i = 2
        while frei.exists():
            frei, i = frei.with_name(f"{Path(name).stem} {i}{endung}"), i + 1
        frei.write_bytes(daten)
        ziel = str(frei)
    eintrag = {"titel": treffer["titel"], "url": url, "art": art, "ziel": ziel, "datum": time.strftime("%d.%m.%Y"),
               "lizenz": treffer.get("lizenz", ""), "preis": treffer.get("preis", "")}
    with _sperre:
        d = _laden(merk)
        tt = _teil(d, pid, tid)
        if all(a["url"] != url for a in tt["ablage"]):
            tt["ablage"].append(eintrag)
            _speichern(merk, d)
            zusatz = ", ".join(filter(None, (eintrag["lizenz"], eintrag["preis"])))
            titel = re.sub(r"[\[\]\r\n]", " ", treffer["titel"])
            with open(ordner / "Projektsuche.md", "a", encoding="utf-8") as md:
                md.write(f"- {eintrag['datum']} {tt['name']} ({art}): [{titel}](<{url}>) {zusatz}\n")
    return {"daten": d, "seite": seite, "ziel": ziel}


# ---------- Projektordner ----------
def _pordner(merk, pid):
    p = _projekt(liste(merk), pid)
    if not p["ordner"] or not Path(p["ordner"]).is_dir():
        raise ValueError("Projekt hat keinen Ordner")
    return Path(p["ordner"])


def inhalt(merk, pid):
    p = _projekt(liste(merk), pid)
    if not p["ordner"] or not Path(p["ordner"]).is_dir():
        return {"dateien": [], "programm": False}
    return ordnerteil.inhalt(Path(p["ordner"]))


def datei(merk, pid, pfad):
    return ordnerteil.datei(_pordner(merk, pid), pfad)


def dateioeffnen(merk, pid, pfad):
    intern.oeffne(ordnerteil.datei(_pordner(merk, pid), pfad))
    return {"ok": True}


def uebernehmen(merk, pid, pfad):
    return {"ziel": ordnerteil.uebernehmen(_pordner(merk, pid), pfad)}


def programm(merk, pid):
    return {"url": ordnerteil.programm(_pordner(merk, pid))}


def bestand(merk, pid):
    return bestandteil.pruefen(_projekt(liste(merk), pid)["teile"])


def bilder(merk, pid, tid, art):
    """Fehlende Vorschaubilder und Lizenzen einer gespeicherten Suche einmal nachholen."""
    treffer = _teil(liste(merk), pid, tid)["such"].get(art, {}).get("treffer", [])
    offen = [x for x in treffer if not x.get("bild") and not x.get("geprueft")]
    with ThreadPoolExecutor(6) as pool:
        funde = dict(zip((x["url"] for x in offen), pool.map(netz.angaben, [x["url"] for x in offen])))
    with _sperre:
        d = _laden(merk)
        for x in _teil(d, pid, tid)["such"].get(art, {}).get("treffer", []):
            if x["url"] in funde:
                x.update(funde[x["url"]], geprueft=True)
        _speichern(merk, d)
    return d


def zuordnen(merk, pid, tid, ordner):
    """Vorhandenes Modell aus der 3D-Bibliothek von Hand einem Teil zuweisen (leer = lösen)."""
    with _sperre:
        d = _laden(merk)
        _teil(d, pid, tid)["stl"] = ordner
        _speichern(merk, d)
    return d


def bibliothek(merk, pid, ordner, an=True):
    """Ordner aus der 3D-Bibliothek unter „Druckteile“ zeigen oder wieder herausnehmen (Dateien bleiben)."""
    with _sperre:
        d = _laden(merk)
        p = _projekt(d, pid)
        liste_ = [o for o in p.get("bibliothek", []) if o != ordner]
        p["bibliothek"] = liste_ + ([ordner] if an else [])
        _speichern(merk, d)
    return d


def box(merk, pid, name, breite, tiefe, hoehe, wand=1.2, boden=1.0, quer=1, laengs=1):
    """Box nach Maß erzeugen, in der 3D-Bibliothek ablegen und ins Projekt nehmen. Nichts wird überschrieben."""
    b, t, h = float(breite), float(tiefe), float(hoehe)
    daten = boxstl.stl(b, t, h, float(wand), float(boden), max(1, int(quer)), max(1, int(laengs)))
    name = str(name).strip() or "Box"
    if pid:
        _projekt(liste(merk), pid)
    stamm = f"{dateien.sauber(name)} {b:g}x{t:g}x{h:g}"
    ordner = dateien.WURZEL / "Aufbewahrung" / "Eigene Boxen"
    ordner.mkdir(parents=True, exist_ok=True)
    ziel, i = ordner / f"{stamm}.stl", 2
    while ziel.exists() and ziel.read_bytes() != daten:
        ziel, i = ordner / f"{stamm} {i}.stl", i + 1
    ziel.write_bytes(daten)
    # ohne Projekt (Reiter „Generatoren“) nur in die Bibliothek
    return {**(bibliothek(merk, pid, "Aufbewahrung/Eigene Boxen") if pid else {}), "datei": ziel.name}


def trefferweg(merk, pid, tid, art, url):
    """Treffer (und eine Merkung dazu) aus der Liste nehmen; Dateien bleiben unberührt."""
    with _sperre:
        d = _laden(merk)
        t = _teil(d, pid, tid)
        if art in t["such"]:
            t["such"][art]["treffer"] = [x for x in t["such"][art]["treffer"] if x["url"] != url]
        t["ablage"] = [a for a in t["ablage"] if a["url"] != url]
        _speichern(merk, d)
    return d
