"""Ordner, PDFs, Bilder und Texte im Reiter „Browser“ zeigen statt in Explorer oder anderen Programmen."""
import html
import os
import tempfile
from pathlib import Path

ZEIGE = None  # der Server setzt hier: Adresse im Reiter „Browser“ laden
DIREKT = (".pdf", ".html", ".htm", ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg")
TEXT = (".txt", ".md", ".log", ".csv", ".json", ".yaml", ".yml", ".ini", ".cfg", ".py", ".ino", ".cpp", ".c", ".h",
        ".js", ".ts", ".kt", ".java", ".ps1", ".bat", ".scad", ".gcode")
ABLAGE = Path(tempfile.gettempdir()) / "werkstatt-ansicht"


def _seite(titel, inhalt):
    ABLAGE.mkdir(exist_ok=True)
    ziel = ABLAGE / "ansicht.html"
    ziel.write_text('<!doctype html><meta charset="utf-8"><style>body{font:16px/1.7 sans-serif;margin:24px;background:#1b1d21;'
                    "color:#ddd}a{color:#6ea8ff}li{list-style:none}pre{white-space:pre-wrap}.aus{color:#888}</style>"
                    f"<h2>{html.escape(titel)}</h2>{inhalt}", encoding="utf-8")
    return ziel.as_uri()


def _liste(ordner):
    zeilen = []
    for f in sorted(ordner.rglob("*"))[:300]:
        if not f.is_file() or any(t.startswith(".") for t in f.relative_to(ordner).parts):
            continue
        name = html.escape(f.relative_to(ordner).as_posix())
        if f.suffix.lower() in DIREKT:
            zeilen.append(f'<li>📄 <a href="{f.as_uri()}">{name}</a></li>')
        else:
            zeilen.append(f'<li class="aus">▫ {name}</li>')
    return "<ul>" + "".join(zeilen) + "</ul><p class='aus'>Ordner: " + html.escape(str(ordner)) + "</p>"


def oeffne(pfad):
    p = Path(pfad).resolve()
    endung = p.suffix.lower()
    if ZEIGE and p.is_dir():
        return ZEIGE(_seite(p.name, _liste(p)))
    if ZEIGE and endung in DIREKT:
        return ZEIGE(p.as_uri())
    if ZEIGE and endung in TEXT:
        return ZEIGE(_seite(p.name, f"<pre>{html.escape(p.read_text(encoding='utf-8', errors='replace')[:400000])}</pre>"))
    os.startfile(p)  # z. B. CAD und Platinen: dafür braucht es das Fachprogramm
