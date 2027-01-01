"""Erzeugt einmalig App-Logo und Icons mit Gemini (Nano Banana) nach web/assets/icons.

Schlüssel kommt nur aus der Umgebungsvariable GEMINI_API_KEY.
Vorhandene Dateien bleiben; neu erzeugen: python generate_assets.py name1 name2
"""
import base64
import io
import json
import os
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

MODELL = os.environ.get("GEMINI_MODELL", "gemini-nano-banana-2.1")
ZIEL = Path(__file__).resolve().parent / "web" / "assets" / "icons"
FARBE = (0xE4, 0xE6, 0xEB)
STIL = ("Single technical UI icon in the style of Autodesk Fusion and PrusaSlicer toolbars. "
        "Pure white lines on a pure black background. Very bold uniform stroke (about 7 percent of the "
        "image width), sharp clean vector look, flat, front view, no shading, no gradient, no 3D, "
        "no text, no letters, no frame. Simple enough to read at 16 pixels. Centered, filling 80 "
        "percent of the square. Subject: ")

ICONS = {
    "logo": "a gear wheel with a 3D printer extruder nozzle in its center, app logo",
    "drucker": "a cube-frame FDM 3D printer with print head and bed",
    "spule": "a filament spool seen slightly from the side with a short filament strand",
    "esp32": "an ESP32 microcontroller module with pins and a zigzag antenna",
    "flash": "a lightning bolt",
    "sortieren": "a folder with two sorting arrows inside",
    "datei": "a document with folded corner containing a small wireframe cube, a 3D model file",
    "etikett": "a price label tag with a hole",
    "bauteil": "an integrated circuit chip with pins",
    "vorrat": "a preserving jar with lid",
    "bestellen": "a shopping cart",
    "werkzeug": "a wrench",
    "einstellungen": "three horizontal sliders with knobs",
}


def erzeugen(name):
    body = {"contents": [{"parts": [{"text": STIL + ICONS[name]}]}],
            "generationConfig": {"responseModalities": ["TEXT", "IMAGE"],
                                 "imageConfig": {"aspectRatio": "1:1"}}}
    anfrage = urllib.request.Request(
        f"https://generativelanguage.googleapis.com/v1beta/models/{MODELL}:generateContent",
        json.dumps(body).encode(),
        {"x-goog-api-key": os.environ["GEMINI_API_KEY"], "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(anfrage, timeout=240) as antwort:
            daten = json.load(antwort)
    except urllib.error.HTTPError as e:
        return f"{name}: FEHLER {e.code} {e.read()[:200].decode(errors='replace')}"
    for teil in daten["candidates"][0]["content"]["parts"]:
        bild = teil.get("inlineData")
        if bild:
            speichern(name, base64.b64decode(bild["data"]))
            return f"{name}: ok"
    return f"{name}: FEHLER kein Bild in der Antwort"


def speichern(name, roh):
    """Helligkeit wird zur Deckkraft: transparenter Hintergrund, eine Farbe."""
    grau = Image.open(io.BytesIO(roh)).convert("L")
    alpha = grau.point(lambda v: 0 if v < 40 else 255 if v > 215 else round((v - 40) * 255 / 175))
    rahmen = alpha.getbbox()
    if rahmen:
        alpha = alpha.crop(rahmen)
    seite = round(max(alpha.size) * 1.08)
    quadrat = Image.new("L", (seite, seite), 0)
    quadrat.paste(alpha, ((seite - alpha.width) // 2, (seite - alpha.height) // 2))
    icon = Image.new("RGBA", (128, 128), FARBE + (0,))
    icon.putalpha(quadrat.resize((128, 128), Image.LANCZOS))
    icon.save(ZIEL / f"{name}.png", optimize=True)


if __name__ == "__main__":
    if not os.environ.get("GEMINI_API_KEY"):
        sys.exit("GEMINI_API_KEY fehlt (Windows: Umgebungsvariablen für Ihr Konto).")
    ZIEL.mkdir(parents=True, exist_ok=True)
    wahl = sys.argv[1:] or [n for n in ICONS if not (ZIEL / f"{n}.png").exists()]
    with ThreadPoolExecutor(4) as pool:
        for zeile in pool.map(erzeugen, wahl):
            print(zeile)
