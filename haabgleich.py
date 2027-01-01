"""ESPHome-YAMLs PC <-> Home Assistant: bei Unterschied gewinnt die neuere, die ältere wird gesichert."""
import shutil
import threading
import time
from pathlib import Path

PC = Path(r"C:\Werkstatt\05-ESPHome\Geraete")
HA = Path(r"\\192.0.2.3\config\esphome")


def _text(p):
    return p.read_bytes().replace(b"\r", b"").strip()


def abgleich():
    getan = []
    if not HA.is_dir() or not PC.is_dir():
        return getan
    namen = {p.name for d in (PC, HA) for p in d.glob("*.yaml")} - {"secrets.yaml"}
    for name in sorted(namen):
        a, b = PC / name, HA / name
        if a.exists() and b.exists():
            if _text(a) == _text(b):
                continue
            quelle, ziel = (a, b) if a.stat().st_mtime >= b.stat().st_mtime else (b, a)
            shutil.copy2(ziel, ziel.with_name(f"{name}.bak-{time.strftime('%Y-%m-%d-%H%M%S')}"))
        else:
            quelle, ziel = (a, b) if a.exists() else (b, a)
        shutil.copy2(quelle, ziel)
        getan.append(f"{name} -> {'Home Assistant' if ziel.parent == HA else 'PC'}")
    return getan


def dauerlauf(pause=60):
    def lauf():
        while True:
            try:
                abgleich()
            except OSError:
                pass  # Server gerade nicht erreichbar, nächste Runde
            time.sleep(pause)
    threading.Thread(target=lauf, daemon=True).start()
