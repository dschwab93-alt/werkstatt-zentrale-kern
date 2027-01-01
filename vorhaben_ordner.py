"""Projektordner im Reiter „Projekte“: Dateien, Stückliste und das 5S-Programm der Checkliste."""
import json
import os
import shutil
import socket
import subprocess
import time
from pathlib import Path

import dateien

PORT_5S = 8792
TYPEN = {".pdf": "application/pdf", ".md": "text/plain; charset=utf-8", ".txt": "text/plain; charset=utf-8",
         ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}
OEFFNEN = (".stl", ".3mf", ".step", ".stp", ".f3d", ".dxf")
OHNE = ("__pycache__", "Recherche", "Masterprompt")
ZEIGEN = (".pdf", ".png", ".jpg", ".jpeg", ".stl", ".3mf")  # nur was Nutzer selbst braucht
PYTHON = Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Python" / "Python312" / "python.exe"


def inhalt(ordner):
    liste = []
    for wurzel, unter, namen in os.walk(ordner):
        unter[:] = sorted(u for u in unter if u not in OHNE and not u.startswith((".", "_")))
        for n in sorted(namen):
            if os.path.splitext(n)[1].lower() in ZEIGEN and ".bak" not in n:
                f = Path(wurzel) / n
                liste.append({"pfad": f.relative_to(ordner).as_posix(), "groesse": f.stat().st_size})
    return {"dateien": liste[:300], "programm": (ordner / "Checkliste" / "server.py").is_file()}


def datei(ordner, pfad):
    ziel = (ordner / pfad).resolve()
    if ordner.resolve() not in ziel.parents or not ziel.is_file() or ziel.suffix.lower() not in (*TYPEN, *OEFFNEN):
        raise ValueError("Datei nicht gefunden")
    return ziel


def uebernehmen(ordner, unterordner):
    """Alle STL/3MF eines Unterordners in die 3D-Bibliothek kopieren; die Originale bleiben."""
    quelle = (ordner / unterordner).resolve()
    if ordner.resolve() not in (quelle, *quelle.parents) or not quelle.is_dir():
        raise ValueError("Ordner nicht gefunden")
    modelle = [f for f in quelle.iterdir() if f.suffix.lower() in dateien.MODELL]
    if not modelle:
        raise ValueError("Keine STL- oder 3MF-Dateien")
    name = dateien.sauber(f"{ordner.name} {quelle.parent.name if quelle.name.upper() == 'STL' else quelle.name}")
    ziel = dateien.WURZEL / "Werkstatt" / name
    ziel.mkdir(parents=True, exist_ok=True)
    neu = 0
    for f in modelle:
        if not (ziel / f.name).exists():
            shutil.copy2(f, ziel / f.name)
            neu += 1
    return f"{neu} neu in 3D-Bibliothek: Werkstatt/{name}"


def _laeuft():
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", PORT_5S)) == 0


def programm(ordner):
    """Startet den Server der Checkliste (falls nötig) und gibt seine Adresse zurück."""
    skript = ordner / "Checkliste" / "server.py"
    if not _laeuft():
        if not skript.is_file() or not PYTHON.is_file():
            raise ValueError("5S-Programm oder Python nicht gefunden")
        subprocess.Popen([str(PYTHON), "-X", "utf8", str(skript), "--ohne-browser"], cwd=str(skript.parent),
                         creationflags=subprocess.CREATE_NO_WINDOW)
        for _ in range(30):
            time.sleep(0.3)
            if _laeuft():
                break
        else:
            raise ValueError("5S-Programm startet nicht")
    return f"http://127.0.0.1:{PORT_5S}/"


def stueckliste(ordner):
    """Artikel der Checkliste samt gespeicherter Modellsuche."""
    try:
        artikel = json.loads((ordner / "Checkliste" / "artikel.json").read_text(encoding="utf-8-sig"))["artikel"]
    except (OSError, ValueError, KeyError):
        return []
    teile = []
    for a in artikel:
        such = {}
        try:
            r = json.loads((ordner / "Druckteile" / "Recherche" / f"{a['id']}.json").read_text(encoding="utf-8"))
            such["druck"] = {"stand": r["stand"], "wort": "aus der Checkliste", "treffer": [
                {"titel": t["titel"], "url": t["url"], "quelle": t["seite"], "lizenz": "", "bild": ""} for t in r["treffer"]]}
        except (OSError, ValueError, KeyError):
            pass
        teile.append({"name": f"{a['id']} {a['name'].split(' (')[0]}"[:80], "masse": a.get("masse", ""), "such": such,
                      "anz": a.get("anz", 1), "einzel": a.get("einzel", 0)})
    return teile
