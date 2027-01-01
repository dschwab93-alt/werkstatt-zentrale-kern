"""Lose Dateien im STL-Ordner selbst einsortieren und die Bibliothek aufs NAS kopieren (nur hinzufügen, nie löschen)."""
import re
import shutil
import tempfile
import threading
import time
from pathlib import Path

import dateien

NAS = Path(r"\\NAS\Nutzer\Backups\Werkstatt-Zentrale\Bibliothek")
RUHE = 20  # Sekunden ohne Änderung: die Datei ist fertig geschrieben
ALLE = 900  # NAS-Abgleich auch ohne neue Datei


def gruppe(name):
    """„Schablone_1_A.stl“ und „Schablone_2_B.stl“ gehören zusammen."""
    stamm = Path(name).stem
    m = re.match(r"(.{3,}?)[ _-]+\d{1,2}(?:[ _-]|$)", stamm)
    return dateien.sauber(m[1] if m else stamm)


def sortieren():
    lose = [f for f in dateien.WURZEL.iterdir() if f.is_file() and f.suffix.lower() in dateien.MODELL + dateien.CAD
            and time.time() - f.stat().st_mtime > RUHE]
    gruppen = {}
    for f in lose:
        gruppen.setdefault(gruppe(f.name), []).append(f)
    for name, fs in gruppen.items():
        cad = [(f.name, f.read_bytes()) for f in fs if f.suffix.lower() in dateien.CAD]
        if cad:
            dateien._cad_ablegen(cad, name)
        modelle = [f for f in fs if f.suffix.lower() in dateien.MODELL]
        for f in fs:
            if f not in modelle:
                f.unlink()
        if modelle:
            kat, produkt, vorhanden = dateien.vorschlag(name, [f.name for f in modelle])
            if vorhanden and dateien.sauber(produkt).lower() != name.lower():
                kat, produkt = "", name  # nie still in ein nur ähnlich heißendes Produkt mischen
            with tempfile.TemporaryDirectory() as t:
                for f in modelle:
                    shutil.move(str(f), str(Path(t) / f.name))
                dateien._hinein(Path(t), dateien._ziel(kat or "Werkstatt", produkt))
    return len(lose)


def spiegeln(quellen=None):
    """Neue und geänderte Dateien aufs NAS kopieren."""
    for name, quelle in (quellen or {"STL": dateien.WURZEL, "CAD": dateien.CAD_WURZEL}).items():
        for f in quelle.rglob("*"):
            if not f.is_file():
                continue
            z = NAS / name / f.relative_to(quelle)
            alt = z.stat() if z.exists() else None
            if not alt or alt.st_size != f.stat().st_size or f.stat().st_mtime - alt.st_mtime > 2:
                z.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, z)


def _lauf():
    zuletzt = 0.0
    while True:
        try:
            neu = sortieren()
            if neu or time.time() - zuletzt > ALLE:
                zuletzt = time.time()
                spiegeln()
        except Exception as e:  # NAS weg oder Datei gerade offen: beim nächsten Durchlauf wieder
            print("Einsortieren:", e)
        time.sleep(15)


def dauerlauf():
    threading.Thread(target=_lauf, daemon=True).start()
