"""Projekte auf dem PC finden: STL/3MF, CAD, Platinen, Code. Löschen geht nur in den Papierkorb."""
import json
import os
import string
import subprocess
import threading
import time
import zipfile
from pathlib import Path

import dateien
import intern

GRUPPEN = {
    "stl": (".stl", ".3mf"),
    "cad": (".f3d", ".f3z", ".step", ".stp", ".iges", ".igs", ".dxf", ".dwg", ".scad", ".fcstd", ".skp", ".ipt", ".iam"),
    "pcb": (".kicad_pro", ".kicad_pcb", ".kicad_sch", ".brd", ".fzz"),
    "code": (".py", ".ino", ".cpp", ".c", ".js", ".ts", ".kt", ".java", ".ps1"),
}
# Ein Ordner mit einer dieser Dateien ist ein Code-Projekt; Unterordner zählen dazu.
WURZEL_ZEICHEN = {".git", "platformio.ini", "package.json", "settings.gradle", "settings.gradle.kts", "pyproject.toml"}
AUSLASSEN = {"windows", "program files", "program files (x86)", "programdata", "$recycle.bin", "system volume information",
             "appdata", "node_modules", "site-packages", "__pycache__", ".git", ".venv", "venv", ".pio", ".gradle", ".cache",
             ".claude", ".espressif", ".platformio", ".vscode", "build", "dist", "managed_components", "esp-idf", "idf",
             "android", "sdk", "programme", "orca-zwei-fenster", "papierkorb", "recovery", "$av_nll", "msocache",
             # Werkzeuge, Zwischenspeicher und Altstände
             "_werkstatt", "_archiv", "_gedaechtnis", "mcp-tools", "tools", "cache", "lib", "vendor", "python",
             "external_components", "packages", ".history", "spooltagbuild", "pylibs", "pylib", "_tools", "libraries", "3rdparty"}
AUSLASSEN_ANFANG = ("claude-konflikte", "sicherung", "python3", ".")

_laeuft = threading.Lock()


def laufwerke():
    """Lokale Festplatten; vom Systemlaufwerk nur das Benutzerprofil, keine Netzlaufwerke."""
    import ctypes
    ziele = [Path.home()]
    for b in string.ascii_uppercase:
        w = f"{b}:\\"
        if b != "C" and ctypes.windll.kernel32.GetDriveTypeW(w) == 3:
            ziele.append(Path(w))
    return ziele


def anzeigename(ordner):
    """Ordner wie „STEP“ oder „gehaeuse“ sagen allein nichts: dann steht das Projekt davor."""
    name = os.path.basename(ordner) or ordner
    if name.lower() in ("step", "stl", "scad", "3mf", "dxf", "cad", "export", "gehaeuse", "gehäuse", "test", "kicad", "pcb"):
        return f"{os.path.basename(os.path.dirname(ordner))} · {name}"
    return name


def suchen(wurzeln):
    gruppen = {g: {} for g in GRUPPEN}

    def merken(gruppe, ordner, datei):
        e = gruppen[gruppe].setdefault(ordner, {"name": anzeigename(ordner), "pfad": ordner,
                                                "arten": {}, "geaendert": 0, "erstellt": 0, "groesse": 0, "dateien": []})
        art = os.path.splitext(datei.name)[1].lower().lstrip(".")
        e["arten"][art] = e["arten"].get(art, 0) + 1
        if len(e["dateien"]) < 60:
            e["dateien"].append(os.path.relpath(datei.path, ordner).replace("\\", "/"))
        try:
            st = datei.stat()
            e["geaendert"] = max(e["geaendert"], int(st.st_mtime))
            e["erstellt"] = min(e["erstellt"] or int(st.st_ctime), int(st.st_ctime))
            e["groesse"] += st.st_size
        except OSError:
            pass

    stapel = [(str(w), None) for w in wurzeln]
    while stapel:
        ordner, projekt = stapel.pop()
        try:
            eintraege = list(os.scandir(ordner))
        except OSError:
            continue
        namen = {e.name.lower() for e in eintraege}
        if not projekt and namen & WURZEL_ZEICHEN and Path(ordner) != Path.home():
            projekt = ordner
        for e in eintraege:
            try:
                if e.is_dir(follow_symlinks=False):
                    n = e.name.lower()
                    if n not in AUSLASSEN and not n.startswith(AUSLASSEN_ANFANG) and not n.endswith("-venv") and not e.is_junction():
                        stapel.append((e.path, projekt))
                    continue
            except (OSError, AttributeError):
                continue
            endung = os.path.splitext(e.name)[1].lower()
            for gruppe, endungen in GRUPPEN.items():
                if endung in endungen:
                    merken(gruppe, (projekt or ordner) if gruppe == "code" else ordner, e)
    return {g: sorted(v.values(), key=lambda x: -x["geaendert"]) for g, v in gruppen.items()}


def _lauf(datei):
    try:
        ergebnis = {"stand": time.strftime("%d.%m.%Y %H:%M"), "gruppen": suchen(laufwerke())}
        datei.write_text(json.dumps(ergebnis, ensure_ascii=False), encoding="utf-8")
    finally:
        _laeuft.release()


def starten(datei):
    if _laeuft.acquire(blocking=False):
        threading.Thread(target=_lauf, args=(datei,), daemon=True).start()
    return {"laeuft": True}


def stand(datei):
    """Letztes Ergebnis; beim ersten Aufruf wird die Suche angestoßen."""
    try:
        d = json.loads(datei.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        starten(datei)
        d = {"stand": "", "gruppen": {}}
    if any("dateien" not in e for g in d["gruppen"].values() for e in g):  # Ergebnis einer älteren Version
        starten(datei)
    d["laeuft"] = _laeuft.locked()
    return d


def _eintrag(datei, pfad, gruppe=""):
    """Nur Ordner, die die Suche selbst gefunden hat."""
    for g, liste in stand(datei)["gruppen"].items():
        for e in liste:
            if e["pfad"] == pfad and (not gruppe or g == gruppe) and os.path.isdir(pfad):
                return e
    raise ValueError("Ordner nicht mehr da – bitte neu suchen")


# Ohne Windows-Verknüpfung: diese Endungen direkt an das passende Programm geben (Reihenfolge = Vorrang).
FUSION = (".f3d", ".f3z", ".step", ".stp", ".iges", ".igs")
KICAD = {".kicad_pro": "kicad.exe", ".kicad_pcb": "pcbnew.exe", ".kicad_sch": "eeschema.exe"}


def _programm(endung):
    """Pfad zu Fusion 360 bzw. KiCad für diese Endung, sonst None."""
    if endung in FUSION:
        wurzel = Path(os.environ.get("LOCALAPPDATA", "")) / "Autodesk/webdeploy/production"
        treffer = list(wurzel.glob("*/Fusion360.exe"))  # Ordnername wechselt mit jedem Update
    elif endung in KICAD:
        treffer = [t for o in (r"C:\Program Files\KiCad", os.path.expandvars(r"%LOCALAPPDATA%\Programs\KiCad"))
               for t in Path(o).glob(f"*/bin/{KICAD[endung]}")]
    else:
        return None
    return max(treffer, key=lambda p: p.stat().st_mtime) if treffer else None


def oeffnen(datei, pfad, name="", gruppe="", programm=False):
    """Öffnet den Ordner, eine gefundene Datei oder (programm) das Projekt in Fusion/KiCad."""
    e = _eintrag(datei, pfad, gruppe)
    if programm:
        rang = [*FUSION] if gruppe == "cad" else [*KICAD]
        passend = [n for n in e.get("dateien", []) if os.path.splitext(n)[1].lower() in rang]
        name = min(passend, key=lambda n: rang.index(os.path.splitext(n)[1].lower()), default="")
    if name and (name not in e.get("dateien", []) or gruppe == "code"):  # Skripte nie starten
        raise ValueError("Diese Datei wird nicht geöffnet")
    ziel = os.path.join(pfad, name) if name else pfad
    exe = _programm(os.path.splitext(name)[1].lower()) if name else None
    if exe:
        subprocess.Popen([str(exe), ziel])
    else:
        intern.oeffne(ziel)
    return {"ok": True, "programm": exe.stem if exe else ""}


def _papierkorb(dateien_liste):
    """In den Windows-Papierkorb; nur lokale Festplatten, sonst wäre es endgültig weg."""
    import ctypes
    from ctypes import wintypes

    for p in dateien_liste:
        if ctypes.windll.kernel32.GetDriveTypeW(os.path.splitdrive(p)[0] + "\\") != 3:
            raise ValueError("Löschen nur auf lokalen Festplatten")

    class Auftrag(ctypes.Structure):
        _fields_ = [("hwnd", wintypes.HWND), ("wFunc", wintypes.UINT), ("pFrom", ctypes.c_void_p),
                    ("pTo", ctypes.c_void_p), ("fFlags", ctypes.c_ushort), ("fAnyOperationsAborted", wintypes.BOOL),
                    ("hNameMappings", ctypes.c_void_p), ("lpszProgressTitle", wintypes.LPCWSTR)]

    liste = ctypes.create_unicode_buffer("\0".join(dateien_liste) + "\0")
    a = Auftrag(None, 3, ctypes.addressof(liste), None, 0x40 | 0x10 | 0x400 | 0x4000, False, None, None)
    if ctypes.windll.shell32.SHFileOperationW(ctypes.byref(a)) or a.fAnyOperationsAborted:
        raise ValueError("Konnte nicht in den Papierkorb legen (Datei offen?)")


def loeschen(datei, pfad, gruppe, name=""):
    """Eine Datei oder alle angezeigten Dateien eines CAD-/STL-Projekts in den Papierkorb."""
    if gruppe not in ("cad", "stl"):
        raise ValueError("Hier wird nichts gelöscht")
    e = _eintrag(datei, pfad, gruppe)
    if name and name not in e.get("dateien", []):
        raise ValueError("Diese Datei gehört nicht zum Projekt")
    weg = [n for n in ([name] if name else e.get("dateien", [])) if os.path.isfile(os.path.join(pfad, n))]
    if weg:
        _papierkorb([os.path.normpath(os.path.join(pfad, n)) for n in weg])
    d = stand(datei)
    d.pop("laeuft", None)
    for x in list(d["gruppen"].get(gruppe, [])):
        if x["pfad"] == pfad:
            x["dateien"] = [n for n in x["dateien"] if os.path.isfile(os.path.join(pfad, n))]
            arten = {}
            for n in x["dateien"]:
                art = os.path.splitext(n)[1].lower().lstrip(".")
                arten[art] = arten.get(art, 0) + 1
            x["arten"] = arten
            if not x["dateien"]:
                d["gruppen"][gruppe].remove(x)
    datei.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    return {"ok": True, "anzahl": len(weg)}


def vorschaubild(datei, pfad, gruppe, name=""):
    """(Typ, Inhalt): Bild im Ordner, Vorschau aus der F3D oder das gezeichnete Netz."""
    e = _eintrag(datei, pfad, gruppe)
    namen = [name] if name in e.get("dateien", []) else e.get("dateien", [])
    ordner = Path(pfad)
    if gruppe == "stl":
        for n in sorted(namen, key=lambda n: not n.lower().endswith(".3mf"))[:1]:
            return dateien.netzbild(ordner / n)
    for n in namen:
        if n.lower().endswith((".f3d", ".f3z")):
            try:
                with zipfile.ZipFile(ordner / n) as z:
                    png = [x for x in z.namelist() if x.lower().endswith(".png")]
                    if png:
                        return "image/png", z.read(max(png, key=lambda x: z.getinfo(x).file_size))
            except (OSError, zipfile.BadZipFile):
                pass
    for wo in (ordner, ordner / "vorschau", ordner.parent / "vorschau"):
        bilder = sorted(b for b in (wo.iterdir() if wo.is_dir() else []) if b.suffix.lower() in (".png", ".jpg", ".jpeg"))
        stamm = {Path(n).stem.lower() for n in namen}
        passend = [b for b in bilder if any(b.stem.lower().startswith(s) or s in b.stem.lower() for s in stamm)]
        wahl = (passend or (bilder if wo == ordner else []))[:1]
        if wahl and wahl[0].stat().st_size < 8_000_000:
            return ("image/png" if wahl[0].suffix.lower() == ".png" else "image/jpeg"), wahl[0].read_bytes()
    return "application/octet-stream", b""
