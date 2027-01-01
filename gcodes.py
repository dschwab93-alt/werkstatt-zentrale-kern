"""G-Codes von den Druckern und vom NAS: Vorschaubild, Herunterladen, in OrcaSlicer öffnen."""
import base64
import json
import re
import subprocess
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

import dateien
import drucker

DIENST = "http://192.0.2.14:8793"


def _hole(url, timeout=8):
    with urllib.request.urlopen(url, timeout=timeout) as r:
        return r.read()


def bild(quelle, datei):
    """PNG der Vorschau, die der Slicer in den G-Code geschrieben hat (oder None)."""
    if quelle == "NAS":
        return _hole(f"{DIENST}/bild?name={urllib.parse.quote(datei)}")
    basis = drucker.DRUCKER[quelle]
    meta = json.loads(_hole(f"{basis}/server/files/metadata?filename={urllib.parse.quote(datei)}"))["result"]
    bilder = meta.get("thumbnails") or []
    if not bilder:
        return None
    pfad = max(bilder, key=lambda t: t.get("width", 0))["relative_path"]
    ordner = datei.rsplit("/", 1)[0] + "/" if "/" in datei else ""
    return _hole(f"{basis}/server/files/gcodes/{urllib.parse.quote(ordner + pfad)}")


def inhalt(quelle, datei):
    if quelle == "NAS":
        return _hole(f"{DIENST}/datei?name={urllib.parse.quote(datei)}", 300)
    return _hole(f"{drucker.DRUCKER[quelle]}/server/files/gcodes/{urllib.parse.quote(datei)}", 300)


def orca(quelle, datei):
    if not dateien.ORCA.exists():
        raise ValueError("OrcaSlicer nicht gefunden")
    name = re.sub(r'[<>:"/\\|?*]', "_", datei.rsplit("/", 1)[-1])
    if not name.lower().endswith(".gcode"):
        raise ValueError("Keine G-Code-Datei")
    ziel = Path(tempfile.mkdtemp(prefix="werkstatt-gcode-")) / name
    ziel.write_bytes(inhalt(quelle, datei))
    profil = dateien.daten_ordner(quelle if quelle in drucker.DRUCKER else "Drucker1")
    subprocess.Popen([str(dateien.ORCA)] + (["--datadir", str(profil)] if profil.is_dir() else []) + [str(ziel)])
    return {"ok": True}
