"""3D-Dateien: Bibliothek <Kategorie>/<Produkt>/<Dateien> mit Ablage per Drag & Drop."""
import base64
import urllib.request
import hashlib
import io
import json
import os
import intern
import re
import shutil
import struct
import subprocess
import tempfile
import time
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import anleitung
import uebersetzen
import benennen
import ersteller

WURZEL = Path.home() / "Documents" / "CAD-3D" / "3D Drucker STL"
MUELL = WURZEL.parent / "Archiv" / "Papierkorb"
VORSCHAU = WURZEL.parent / ".vorschau"
EINGANG = Path(tempfile.gettempdir()) / "werkstatt-3d-eingang"
QUELLE = ".quelle.json"  # Herkunft: Link, Titel, Ersteller
MODELL = (".stl", ".3mf")  # nur was sich als Vorschau zeichnen lässt
BEILAGE = ()
CAD = (".step", ".stp", ".f3d", ".f3z", ".dxf", ".scad", ".iges", ".igs")  # landet unter „CAD“, nicht bei den STL
CAD_WURZEL = Path.home() / "Documents" / "CAD-3D" / "CAD"
CAD_NEU = lambda: None  # der Server hängt hier die Neusuche des CAD-Reiters ein
ORCA = Path("C:/Program Files/OrcaSlicer/orca-slicer.exe")
PROFILE = Path("C:/Werkstatt/02-3D-Druck/Orca-Zwei-Fenster")  # je Drucker ein eigener Datenordner
# Eigener OrcaSlicer mit Tabs (29.12.2026): ein Fenster, ein Datenordner für beide Drucker.
# Gibt es ihn nicht (Werkbank), bleibt es beim alten Orca mit zwei Ordnern.
EIGEN = Path("C:/Werkstatt/OrcaEigen/app/orca-slicer.exe").is_file()
EIGEN_DATEN = Path("C:/Werkstatt/OrcaEigen/daten")
MASCHINE = {"Drucker1": "Drucker1 Kobra S1 ohne ACE", "Drucker2": "Drucker2 Sidewinder X2 0.4 nozzle"}
if EIGEN:
    ORCA = Path("C:/Werkstatt/OrcaEigen/app/orca-slicer.exe")


def daten_ordner(drucker):
    return EIGEN_DATEN if EIGEN else PROFILE / drucker
DRUCKER = ("Drucker1", "Drucker2")

KATEGORIEN = {
    "3D-Drucker": "drucker1 kobra anycubic drucker2 sidewinder artillery nozzle duese hotend benchy calibration kalibrierung",
    "Filament": "filament spool spule splitter drybox trockenbox rfid ptfe spooler",
    "Aufbewahrung": "bin box kiste crate storage gridfinity organizer tray skadis lastare schublade drawer regal shelf",
    "Werkstatt": "tool werkzeug dremel wrench zange pliers clamp jig schablone werkbank loet solder bosch",
    "Elektronik & SmartHome": "esp32 esphome arduino raspberry aqara sonoff shelly unifi wago hutschiene din netzteil sensor case gehaeuse zigbee",
    "Licht": "lamp lampe leuchte light led wled nanoleaf lantern diffusor",
    "Haushalt": "kitchen kueche bathroom coaster untersetzer trash muell dose clip soap holder",
    "Deko & Saison": "christmas xmas weihnacht halloween pumpkin easter ostern egg bunny deko vase",
    "Ersatzteile": "ersatzteil replacement spare repair gear zahnrad",
}


def sauber(name):
    """Lesbarer Name ohne Download-Müll."""
    name = re.sub(r"^(obj_\d+_|\d{5,7}-)|-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", "", name)
    name = re.sub(r"(?i)[-_ ]*(model[_ ]files|stls?|print[_ ]files)$| - \d{6,}$| \(\d+\)$|\.step$", "", name)
    name = re.sub(r'[<>:"/\\|?*+_ ]+', " ", name)
    return name.strip(" .-")[:80] or "Teil"


def woerter(text):
    text = text.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue")
    return set(w for w in re.split(r"[^a-z0-9]+", text) if len(w) > 2)


def _pfad(rel):
    p = (WURZEL / rel).resolve()
    if p != WURZEL.resolve() and WURZEL.resolve() not in p.parents:
        raise ValueError("Pfad außerhalb der Bibliothek")
    return p


def editor_ablegen(name, zu, daten):
    """STL-Export aus dem 3D-Editor: neben das Original, sonst in „3D-Editor/Exporte“; nie überschreiben."""
    stamm = sauber(Path(name).stem) or "Export"
    ordner = _pfad(zu).parent if zu else WURZEL / "3D-Editor" / "Exporte"
    ordner.mkdir(parents=True, exist_ok=True)
    ziel, i = ordner / f"{stamm} editor.stl", 2
    while ziel.exists():
        ziel, i = ordner / f"{stamm} editor {i}.stl", i + 1
    ziel.write_bytes(daten)
    return {"datei": ziel.relative_to(WURZEL).as_posix()}


LEER = 3700  # so groß ist ein leeres 400x300-Bild; das wird nie aufgehoben
WAHL = ".vorschau.png"  # selbst gewähltes Vorschaubild eines Produkts


def _foto(prod):
    """Produktfoto der Modellseite, falls beim Download gemerkt."""
    try:
        url = str(json.loads((prod / QUELLE).read_text(encoding="utf-8")).get("bild", ""))
    except (OSError, ValueError, AttributeError):
        return ""
    return url if url.startswith("https://") else ""


def vorschau(kategorie, produkt, png="", url=""):
    """Vorschaubild setzen (PNG aus dem Browser oder Foto-Adresse); ohne beides wieder automatisch."""
    ziel = _ziel(kategorie, produkt) / WAHL
    if url:
        if not url.startswith("https://"):
            raise ValueError("Keine gültige Bildadresse")
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=20) as r:
            daten = r.read(5_000_001)
    elif png:
        daten = base64.b64decode(png.split(",", 1)[1])
    else:
        ziel.unlink(missing_ok=True)
        return {"ok": True}
    if len(daten) > 5_000_000 or not daten.startswith((b"\x89PNG", b"\xff\xd8", b"RIFF")):
        raise ValueError("Kein Bild (PNG, JPG oder WebP, höchstens 5 MB)")
    ziel.write_bytes(daten)
    return {"ok": True}


DRUCKER_VON_MODELL = {"Anycubic Kobra S1": "Drucker1", "Artillery Sidewinder X2": "Drucker2"}
_drucker_merk = {}


def _drucker(datei):
    """Für welchen eigenen Drucker eine 3MF gespeichert wurde."""
    schluessel = (str(datei), datei.stat().st_mtime)
    if schluessel not in _drucker_merk:
        try:
            with zipfile.ZipFile(datei) as z:
                modell = json.loads(z.read("Metadata/project_settings.config")).get("printer_model")
        except (OSError, KeyError, ValueError, AttributeError, zipfile.BadZipFile):
            modell = None
        _drucker_merk[schluessel] = DRUCKER_VON_MODELL.get(modell, "") if isinstance(modell, str) else ""
    return _drucker_merk[schluessel]


def auto_bild(prod):
    """Foto des fertigen Drucks als Vorschaubild: erst von der Modellseite, sonst aus der 3MF."""
    if (prod / WAHL).is_file():
        return False
    try:
        if _foto(prod):
            vorschau(prod.parent.name, prod.name, url=_foto(prod))
            return True
    except (OSError, ValueError):
        pass
    for datei in sorted(prod.rglob("*.3mf")):
        try:
            with zipfile.ZipFile(datei) as z:
                fotos = sorted(n for n in z.namelist() if n.startswith("Auxiliaries/Model Pictures/")
                               and n.lower().endswith((".png", ".jpg", ".jpeg", ".webp")))
                if fotos and z.getinfo(fotos[0]).file_size <= 5_000_000:
                    (prod / WAHL).write_bytes(z.read(fotos[0]))
                    return True
        except (OSError, zipfile.BadZipFile):
            continue
    return False


LESBAR = (".pdf", ".html", ".md")


def _anleitungen(prod):
    """PDFs und Anleitungen eines Produkts, PDFs zuerst."""
    funde = [f for o, muster in ((prod, "*"), (prod / anleitung.ORDNER, "**/*")) if o.is_dir() for f in o.glob(muster)
             if f.is_file() and f.suffix.lower() in LESBAR and not f.name.startswith(".")]
    return [f.relative_to(prod).as_posix() for f in sorted(funde, key=lambda f: (f.suffix.lower() != ".pdf", f.name.lower()))]


def _herkunft(prod):
    """Link zur Modellseite, falls das Produkt aus dem Browser kam."""
    try:
        url = str(json.loads((prod / QUELLE).read_text(encoding="utf-8")).get("url", ""))
    except (OSError, ValueError, AttributeError):
        return ""
    return url if url.startswith(("http://", "https://")) else ""


def liste():
    produkte = []
    if WURZEL.exists():
        for kat in sorted(k for k in WURZEL.iterdir() if k.is_dir()):
            for prod in sorted(x for x in kat.iterdir() if x.is_dir()):
                dateien = sorted(f.relative_to(prod).as_posix() for f in prod.rglob("*") if f.is_file() and not f.name.startswith(".")
                                 and f.relative_to(prod).parts[0] != anleitung.ORDNER)
                bild = next((d for d in dateien if d.lower().endswith(".3mf")), None) \
                    or next((d for d in dateien if d.lower().endswith(".stl")), None)
                info = {}
                for d in dateien:
                    st = (prod / d).stat()
                    info[d] = [int(st.st_ctime), st.st_size]
                produkte.append({"info": info, "erstellt": int(prod.stat().st_ctime), "kategorie": kat.name, "name": prod.name, "dateien": dateien, "bild": bild,
                                 "anleitung": (prod / anleitung.ORDNER).is_dir(), "anleitungen": _anleitungen(prod), "drucker": {d: _drucker(prod / d) for d in dateien if d.lower().endswith(".3mf")}, "quelle": _herkunft(prod), "foto": _foto(prod),
                                 "vorschau": int((prod / WAHL).stat().st_mtime) if (prod / WAHL).is_file() else 0})
    vorhanden = {p["kategorie"] for p in produkte}
    return {"wurzel": str(WURZEL), "produkte": produkte, "kategorien": sorted(vorhanden | set(KATEGORIEN))}


def vorschlag(titel, namen):
    """Passendes Produkt oder passende Kategorie zu einem Download."""
    w = woerter(titel + " " + " ".join(namen))
    best, punkte = None, 0.0
    for p in liste()["produkte"]:
        pw = woerter(p["name"])
        treffer = len(pw & w) / len(pw) if pw else 0
        if treffer > punkte:
            best, punkte = p, treffer
    if best and punkte >= 0.6:
        return best["kategorie"], best["name"], True
    zahl = {k: sum(1 for s in v.split() if s in w or s + "s" in w) for k, v in KATEGORIEN.items()}
    kat = max(zahl, key=zahl.get)
    return (kat if zahl[kat] else ""), sauber(titel), False


def _cad_ablegen(dateien_, titel):
    """CAD-Dateien nach CAD/<Modell>; gleiche Datei nicht doppelt."""
    ordner = CAD_WURZEL / sauber(titel)
    ordner.mkdir(parents=True, exist_ok=True)
    for n, inhalt in dateien_:
        s, e = os.path.splitext(n)
        ziel, i = ordner / (sauber(s) + e.lower()), 2
        while ziel.exists() and ziel.read_bytes() != inhalt:
            ziel, i = ordner / f"{sauber(s)} {i}{e.lower()}", i + 1
        if not ziel.exists():
            ziel.write_bytes(inhalt)
    CAD_NEU()
    return f"{len(dateien_)} CAD-Datei(en) unter CAD → {ordner.name}"


def eingang(dateiname, daten, schluessel="", info=None):
    """Nimmt eine gezogene Datei an, entpackt ZIPs, liefert den Vorschlag."""
    dateiname = Path(dateiname).name
    stamm, endung = os.path.splitext(dateiname)
    gefunden, beilagen, cad = [], [], []
    if endung.lower() == ".zip":
        with zipfile.ZipFile(io.BytesIO(daten)) as z:
            for n in z.namelist():
                if n.lower().endswith(MODELL + BEILAGE) and "__MACOSX" not in n:
                    gefunden.append((Path(n).name, z.read(n)))
                elif n.lower().endswith(CAD) and "__MACOSX" not in n:
                    cad.append((Path(n).name, z.read(n)))
                elif n.lower().endswith(".pdf") and "__MACOSX" not in n:
                    beilagen.append((Path(n).name, z.read(n)))
    elif endung.lower() in MODELL + BEILAGE:
        gefunden.append((dateiname, daten))
    elif endung.lower() in CAD:
        cad.append((dateiname, daten))
    cad_meldung = _cad_ablegen(cad, (info or {}).get("titel") or stamm) if cad else ""
    if not gefunden and cad_meldung:
        return {"hinweis": cad_meldung}
    if not gefunden:
        raise ValueError(f"{dateiname}: keine 3D-Dateien enthalten")
    for alt in EINGANG.glob("*") if EINGANG.exists() else []:
        if time.time() - alt.stat().st_mtime > 86400:
            shutil.rmtree(alt, ignore_errors=True)
    EINGANG.mkdir(exist_ok=True)
    ordner = Path(tempfile.mkdtemp(dir=EINGANG))
    namen = []
    for n, inhalt in gefunden:
        s, e = os.path.splitext(n)
        neu, i = sauber(s) + e.lower(), 2
        while (ordner / neu).exists():
            if (ordner / neu).read_bytes() == inhalt:
                break
            neu, i = f"{sauber(s)} {i}{e.lower()}", i + 1
        if not (ordner / neu).exists():
            (ordner / neu).write_bytes(inhalt)
            namen.append(neu)
    info = dict(info or {})
    text = str(info.pop("text", "") or "").strip()
    for n, inhalt in beilagen:  # PDF-Anleitungen aus der ZIP
        (ordner / anleitung.ORDNER).mkdir(exist_ok=True)
        (ordner / anleitung.ORDNER / (sauber(Path(n).stem) + ".pdf")).write_bytes(inhalt)
    for n in namen:  # 3MF von MakerWorld & Co. kennen Titel und Ersteller
        if n.lower().endswith(".3mf"):
            for k, v in ersteller.angaben(ordner / n).items():
                info.setdefault(k, v)
    namen, titel, umbenannt, hinweis = _benennen(ordner, namen, info.get("titel") or sauber(stamm), schluessel)
    kat, produkt, vorhanden = vorschlag(titel, namen)
    # Auf Deutsch, wenn sinnvoll (29.12.2026): Dateinamen und der Name eines neuen Produkts.
    titel = sauber(titel)
    neu = uebersetzen.deutsch([Path(n).stem for n in namen] + [titel])
    for i, n in enumerate(namen):
        stamm, e = Path(n).stem, Path(n).suffix
        ziel = sauber(neu[stamm]) + e if stamm in neu else n
        if ziel != n and not (ordner / ziel).exists():
            (ordner / n).rename(ordner / ziel)
            namen[i] = ziel
            umbenannt = [*umbenannt, [n, ziel]]
    titel = sauber(neu.get(titel, titel))
    if not vorhanden:
        produkt = titel
    if len(text) > 200:
        werte, fehler = anleitung.schreiben(ordner, titel, info, text, namen, schluessel)
        hinweis = " ".join(filter(None, (hinweis, fehler)))
        if werte:
            info["werte"] = werte
    if info:
        info.setdefault("datum", time.strftime("%Y-%m-%d"))
        (ordner / QUELLE).write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    hinweis = " · ".join(filter(None, (hinweis, cad_meldung)))
    analyse = next((a for n in namen if n.lower().endswith(".3mf") and (a := ersteller.analyse(ordner / n))), "")
    return {"analyse": analyse, "id": ordner.name, "quelle": dateiname, "dateien": namen, "kategorie": kat, "produkt": produkt,
            "vorhanden": vorhanden, "titel": sauber(titel), "umbenannt": umbenannt, "hinweis": hinweis,
            "anleitung": (ordner / anleitung.ORDNER).is_dir(), "werte": info.get("werte", {})}


def kopie_hinein(quelle):
    """Fremde STL/3MF zum Bearbeiten in die Bibliothek kopieren; das Original bleibt."""
    wurzel = WURZEL.resolve()
    if wurzel in quelle.resolve().parents:  # liegt schon in der Bibliothek
        return {"datei": quelle.resolve().relative_to(wurzel).as_posix()}
    stamm, endung = sauber(quelle.stem), quelle.suffix.lower()
    ordner = _ziel("Werkstatt", stamm)
    ordner.mkdir(parents=True, exist_ok=True)
    ziel, i, inhalt = ordner / f"{stamm}{endung}", 2, quelle.read_bytes()
    while ziel.exists() and ziel.read_bytes() != inhalt:
        ziel, i = ordner / f"{stamm} {i}{endung}", i + 1
    if not ziel.exists():
        ziel.write_bytes(inhalt)
    return {"datei": ziel.relative_to(WURZEL).as_posix()}


def _netz(datei):
    """Dreiecke und Vorschaubild einer Datei für die KI."""
    png = None
    if datei.suffix.lower() == ".3mf":
        with zipfile.ZipFile(datei) as z:
            tris = benennen.dreiecke(_netz_aus_3mf(z))
    else:
        tris = benennen.dreiecke(datei.read_bytes())
    if tris:
        png = benennen.bild(tris)
    return benennen.masse(tris), png


def _benennen(ordner, namen, titel, schluessel):
    """Ersetzt kryptische Datei- und Produktnamen; Fehler halten das Einsortieren nie auf."""
    krumm = [n for n in namen if benennen.kryptisch(Path(n).stem)][:12]
    if not krumm and not benennen.kryptisch(titel):
        return namen, titel, [], ""
    neu, produkt, hinweis = {}, "", ""
    if schluessel:
        try:
            teile = [(n, *_netz(ordner / n)) for n in (krumm or namen[:4])]
            neu, produkt = benennen.fragen(schluessel, titel, namen, teile)
        except Exception as e:
            hinweis = f"KI-Benennung fehlgeschlagen: {e}"[:200]
    else:
        hinweis = "Kein Anthropic-Schlüssel in den Einstellungen – kryptische Namen ohne KI behandelt."
    if benennen.kryptisch(titel) and produkt:
        titel = sauber(produkt)
    paare = []
    for n in krumm:
        ersatz = neu.get(n) or ("" if benennen.kryptisch(titel) else titel)
        if not ersatz:
            continue
        stamm, e = sauber(str(ersatz)), Path(n).suffix.lower()
        ziel, i = stamm + e, 2
        while (ordner / ziel).exists() and ziel != n:
            ziel, i = f"{stamm} {i}{e}", i + 1
        (ordner / n).rename(ordner / ziel)
        namen[namen.index(n)] = ziel
        paare.append([n, ziel])
    return namen, titel, paare, hinweis


def _hinein(quelle, ziel):
    """Verschiebt alle Dateien; Doppelte entfallen, nichts wird überschrieben."""
    neu = doppelt = 0
    # Kommt etwas von einer ANDEREN Modellseite dazu, behält der Ordner seine Herkunft und Anleitung.
    alt, frisch = _herkunft(ziel), _herkunft(quelle)
    fremd = bool(alt and frisch) and alt.split("#")[0] != frisch.split("#")[0]
    for f in [f for f in quelle.rglob("*") if f.is_file()]:
        z = ziel / f.relative_to(quelle)
        z.parent.mkdir(parents=True, exist_ok=True)
        # neuer Download ersetzt Herkunftsangaben und die erzeugte Anleitung (sonst „Anleitung 2, 3, …“)
        if fremd and f.name == QUELLE:
            f.unlink()
            continue
        if not fremd and f.name == QUELLE or (not fremd and f.name == "Anleitung.html" and f.parent.name == anleitung.ORDNER):
            z.unlink(missing_ok=True)
        pruef = hashlib.md5(f.read_bytes()).digest()
        i, frei = 2, z
        while frei.exists() and hashlib.md5(frei.read_bytes()).digest() != pruef:
            frei, i = z.with_name(f"{z.stem} {i}{z.suffix}"), i + 1
        if frei.exists():
            doppelt += 1
            f.unlink()
        else:
            shutil.move(str(f), str(frei))
            neu += 1
    shutil.rmtree(quelle, ignore_errors=True)
    return neu, doppelt


def _ziel(kategorie, produkt):
    if not kategorie.strip() or not produkt.strip():
        raise ValueError("Kategorie und Produktname angeben")
    return _pfad(f"{sauber(kategorie)}/{sauber(produkt)}")


def ablegen(ident, kategorie, produkt):
    quelle = EINGANG / Path(ident).name
    if not ident or not quelle.is_dir():
        raise ValueError("Eingang abgelaufen, bitte erneut ziehen")
    ziel = _ziel(kategorie, produkt)
    neu, doppelt = _hinein(quelle, ziel)
    auto_bild(ziel)
    return {"neu": neu, "doppelt": doppelt}


def verschieben(alt, kategorie, produkt):
    quelle, ziel = _pfad(alt), _ziel(kategorie, produkt)
    if len(Path(alt).parts) != 2 or not quelle.is_dir():
        raise ValueError("Produkt nicht gefunden")
    if quelle != ziel:
        _hinein(quelle, ziel)
    return {"ok": True}


def kopieren(alt, kategorie):
    """Produkt in eine Kategorie kopieren; gibt es den Namen schon, mit Zusatz "Kopie"."""
    quelle = _pfad(alt)
    if len(Path(alt).parts) != 2 or not quelle.is_dir():
        raise ValueError("Produkt nicht gefunden")
    ziel, i = _ziel(kategorie, quelle.name), 1
    while ziel.exists():
        ziel, i = _ziel(kategorie, f"{quelle.name} Kopie{'' if i == 1 else ' ' + str(i)}"), i + 1
    shutil.copytree(quelle, ziel)
    return {"ok": True}


def entfernen(alt):
    """Produkt (Kategorie/Produkt) oder einzelne Datei darin in den Papierkorb."""
    quelle, teile = _pfad(alt), Path(alt).parts
    ablage = MUELL / f"{time.strftime('%Y-%m-%d %H%M%S')} {teile[1] if len(teile) > 1 else ''}"
    if len(teile) == 2 and quelle.is_dir():
        _hinein(quelle, ablage)
        return {"ok": True}
    if len(teile) < 3 or not quelle.is_file():
        raise ValueError("Produkt oder Datei nicht gefunden")
    ablage.mkdir(parents=True, exist_ok=True)
    ziel, i = ablage / quelle.name, 2
    while ziel.exists():
        ziel, i = ablage / f"{quelle.stem} {i}{quelle.suffix}", i + 1
    shutil.move(str(quelle), str(ziel))
    produkt = _pfad("/".join(teile[:2]))
    if not any(f.is_file() and not f.name.startswith(".") and anleitung.ORDNER not in f.parts
               for f in produkt.rglob("*")):
        _hinein(produkt, ablage)  # letzte Datei weg: der leere Ordner geht mit
    return {"ok": True}


def oeffnen(rel):
    p = _pfad(rel)
    if p.name == anleitung.ORDNER and (p / "Anleitung.html").is_file() and not any(p.glob("*.pdf")):
        intern.oeffne(p / "Anleitung.html")
        return {"ok": True}
    if p.is_file() and p.suffix.lower() not in MODELL + BEILAGE + LESBAR:
        raise ValueError("Dateityp wird nicht geöffnet")
    intern.oeffne(p)
    return {"ok": True}


def _netz_aus_3mf(z):
    """3MF ohne Vorschaubild: alle Netze einsammeln und als STL nebeneinander legen."""
    teile, x0 = [], 0.0
    for name in z.namelist():
        if not name.endswith(".model"):
            continue
        ecken, flaechen = [], []
        for _, el in ET.iterparse(z.open(name)):
            tag = el.tag.rsplit("}", 1)[-1]
            if tag == "vertex":
                ecken.append(tuple(float(el.get(a)) for a in "xyz"))
            elif tag == "triangle":
                flaechen.append(tuple(int(el.get(a)) for a in ("v1", "v2", "v3")))
            elif tag == "mesh":
                if flaechen:
                    dx = x0 - min(e[0] for e in ecken)
                    teile += [[(ecken[i][0] + dx, ecken[i][1], ecken[i][2]) for i in f] for f in flaechen]
                    x0 = dx + max(e[0] for e in ecken) + 5
                ecken, flaechen = [], []
    aus = bytearray(80) + struct.pack("<I", len(teile))
    for t in teile:
        aus += struct.pack("<12fH", 0, 0, 0, *t[0], *t[1], *t[2], 0)
    return bytes(aus) if teile else b""


def _seitenwerte(datei):
    """Druckwerte aus der Projektbeschreibung, für STL und 3MF ohne eigene Werte."""
    teile = datei.relative_to(WURZEL.resolve()).parts
    try:
        quelle = json.loads((WURZEL / teile[0] / teile[1] / QUELLE).read_text(encoding="utf-8"))
        return anleitung.pruefen(quelle.get("werte"))
    except (OSError, ValueError, IndexError, AttributeError):
        return {}


def orca(drucker, pfade, modus="eigen"):
    """Öffnet OrcaSlicer mit dem Profilordner des Druckers.

    modus "eigen": nur die Teile, Einstellungen von Nutzer. "ersteller": dazu die Druckwerte aus der 3MF.
    """
    if drucker not in DRUCKER:
        raise ValueError("Unbekannter Drucker")
    daten = daten_ordner(drucker)
    if not ORCA.exists() or not daten.is_dir():
        raise ValueError("OrcaSlicer oder Druckerprofil nicht gefunden")
    quellen = [p for p in map(_pfad, pfade) if p.suffix.lower() in MODELL]
    werte, meldung = {}, ""
    laeuft = EIGEN and ersteller._laeuft(daten)
    if EIGEN and not laeuft:  # neues Fenster: gleich den richtigen Drucker vorwählen
        conf = ersteller._conf(daten)
        conf["presets"]["machine"] = MASCHINE[drucker]
        ersteller.waehlen(daten, conf)
    if laeuft:  # neuer Tab; nach dem Drucker fragt Orca selbst
        if modus == "ersteller":
            meldung = "Orca läuft schon: neuer Tab ohne die Werte des Erstellers (die gehen nur, wenn Orca vorher zu ist)."
    elif modus == "ersteller":
        for p in quellen:
            werte = ersteller.werte(p) or _seitenwerte(p)
            if werte:
                titel, basis = ersteller.preset(daten, p.parent.name, werte)
                meldung = f"{titel} (auf Basis {basis}): " + ", ".join(f"{k}={v}" for k, v in werte.items())
                break
        else:
            meldung = "Keine Ersteller-Werte in der Datei – mit deinem Profil geöffnet."
    if pfade and not werte:
        ersteller.zurueck(daten)
    offen = []
    if quellen:
        ablage = Path(tempfile.mkdtemp(prefix="werkstatt-orca-"))
        for p in quellen:
            # Aus dem Reiter „3MF“: deine für diesen Drucker gespeicherte Datei unverändert öffnen.
            if p.suffix.lower() == ".3mf" and not (modus == "projekt" and _drucker(p) == drucker):
                p = ersteller.nur_geometrie(p, ablage / p.name, bool(werte))
            offen.append(str(p))
    subprocess.Popen([str(ORCA), "--datadir", str(daten)] + offen)
    return {"ok": True, "meldung": meldung}


def _merkdatei(rel):
    st = _pfad(rel).stat()
    return VORSCHAU / (hashlib.md5(f"{rel}|{st.st_size}|{st.st_mtime_ns}".encode()).hexdigest() + ".png")


def merken(rel, png):
    """Vom Browser gezeichnetes Vorschaubild aufheben."""
    daten = base64.b64decode(png.split(",", 1)[1])
    if not daten.startswith(b"\x89PNG") or not LEER < len(daten) <= 2_000_000:
        raise ValueError("Kein Vorschaubild")
    VORSCHAU.mkdir(exist_ok=True)
    _merkdatei(rel).write_bytes(daten)
    return {"ok": True}


def bild(rel):
    """3MF: eingebettetes PNG, sonst das Netz als STL; der Browser zeichnet STL."""
    if Path(rel).name == WAHL:
        daten = _pfad(rel).read_bytes()  # JPG/WebP = Foto, das füllt die Kachel
        return ("image/jpeg" if daten[:2] == b"\xff\xd8" else "image/webp" if daten[:4] == b"RIFF" else "image/png"), daten
    if _merkdatei(rel).exists() and _merkdatei(rel).stat().st_size > LEER:
        return "image/png", _merkdatei(rel).read_bytes()
    return netzbild(_pfad(rel))


def netz(p):
    """Netz als STL-Bytes für die 3D-Ansicht."""
    if p.suffix.lower() == ".3mf":
        with zipfile.ZipFile(p) as z:
            return _netz_aus_3mf(z)
    if p.suffix.lower() == ".stl" and p.stat().st_size < 200_000_000:
        return p.read_bytes()
    raise ValueError("Keine 3D-Ansicht für diese Datei (nur STL/3MF bis 90 MB)")


def netzbild(p):
    if p.suffix.lower() == ".3mf":
        with zipfile.ZipFile(p) as z:
            png = sorted((n for n in z.namelist() if n.lower().endswith(".png")),
                         key=lambda n: (not n.lower().endswith(("plate_1.png", "thumbnail.png")), "small" in n))
            if png:
                return "image/png", z.read(png[0])
            return "model/stl", _netz_aus_3mf(z)
    if p.suffix.lower() == ".stl" and p.stat().st_size < 200_000_000:
        return "model/stl", p.read_bytes()
    return "application/octet-stream", b""
