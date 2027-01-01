"""Kryptische Modellnamen („Objekt 1“, „obj_3“, „Körper27“) von Claude benennen lassen."""
import base64
import io
import json
import re
import struct
import urllib.request

from PIL import Image, ImageDraw

MODELL = "claude-haiku-5-5"
_FUELL = (r"(objekt|object|obj|k(ö|oe)rper|body|bauteil|teil|part|komponente|component|mesh|netz|solid|shape|"
          r"extru\w*|untitled|unbenannt|neu|new|model|modell|plate|platte|druck|print|export|final|stl|3mf|fusion|v|x)")


def kryptisch(stamm):
    """True, wenn vom Namen nach Abzug von Füllwörtern und Zahlen nichts Sprechendes bleibt."""
    rest = re.sub(r"(?i)(?<![a-zäöü])" + _FUELL + r"(?![a-zäöü])", " ", stamm.replace("_", " "))
    return not re.search(r"[A-Za-zÄÖÜäöüß]{3,}", rest) or bool(re.fullmatch(r"[0-9a-fA-F\- ]{8,}", stamm))


def dreiecke(stl):
    n = struct.unpack_from("<I", stl, 80)[0] if len(stl) > 84 else 0
    if 84 + 50 * n == len(stl):
        werte = [struct.unpack_from("<9f", stl, 96 + 50 * i) for i in range(n)]
    else:
        p = [float(x) for m in re.findall(rb"vertex\s+(\S+)\s+(\S+)\s+(\S+)", stl) for x in m]
        werte = [p[i:i + 9] for i in range(0, len(p) - 8, 9)]
    return [(t[0:3], t[3:6], t[6:9]) for t in werte]


def masse(tris):
    if not tris:
        return ""
    ecken = [e for t in tris for e in t]
    return " x ".join(f"{max(e[i] for e in ecken) - min(e[i] for e in ecken):.0f}" for i in range(3)) + " mm"


def bild(tris):
    """Schräge Ansicht als PNG (Maler-Algorithmus), damit Claude die Form sieht."""
    tris = tris[::max(1, len(tris) // 60000)]
    ca, sa, cb, sb = 0.825, 0.565, 0.498, 0.867
    flach = []
    for t in tris:
        p = []
        for x, y, z in t:
            u, w = x * ca - y * sa, x * sa + y * ca
            p.append((u, -(w * cb + z * sb), -w * sb + z * cb))
        flach.append(p)
    xs, ys = [e[0] for t in flach for e in t], [e[1] for t in flach for e in t]
    s = 360 / (max(max(xs) - min(xs), max(ys) - min(ys)) or 1)
    mx, my = (max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2
    img = Image.new("RGB", (384, 384), "white")
    g = ImageDraw.Draw(img)
    for a, b, c in sorted(flach, key=lambda t: t[0][2] + t[1][2] + t[2][2]):
        u, w = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
        n = (u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0])
        h = int(60 + 150 * abs(0.3 * n[0] - 0.4 * n[1] + 0.86 * n[2]) / (sum(v * v for v in n) ** 0.5 or 1))
        g.polygon([(192 + (p[0] - mx) * s, 192 + (p[1] - my) * s) for p in (a, b, c)], fill=(h, h, h + 8))
    aus = io.BytesIO()
    img.save(aus, "PNG")
    return aus.getvalue()


def fragen(schluessel, titel, alle, teile):
    """teile: [(Dateiname, Maße, PNG oder None)] -> ({Dateiname: neuer Stamm}, Produktname)."""
    inhalt = [{"type": "text", "text": f"Download/Produkt: {titel!r}. Alle Dateien: {', '.join(alle[:60])}"}]
    for name, mass, png in teile:
        inhalt.append({"type": "text", "text": f"Datei {name!r}, Maße {mass or 'unbekannt'}:"})
        if png:
            inhalt.append({"type": "image", "source": {"type": "base64", "media_type": "image/png",
                                                       "data": base64.b64encode(png).decode()}})
    auftrag = ("Du benennst 3D-Druck-Dateien. Antworte nur mit JSON: "
               '{"produkt": "<kurzer deutscher Name des Gesamtprodukts>", "dateien": {"<alter Dateiname>": "<neuer Name ohne Endung>"}}. '
               "Deutsch, 2 bis 5 Wörter, was das Teil ist (z. B. 'Deckel rund 80 mm'), keine Fantasie über den Zweck, "
               "keine Nummern wie 'Objekt 1'. Gleiche Teile unterscheidest du über Größe oder Form.")
    daten = {"model": MODELL, "max_tokens": 2000, "system": auftrag, "messages": [{"role": "user", "content": inhalt}]}
    req = urllib.request.Request("https://api.anthropic.com/v1/messages", data=json.dumps(daten).encode(), headers={
        "x-api-key": schluessel, "anthropic-version": "2023-06-01", "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        antwort = json.loads(r.read())
    roh = "".join(b.get("text", "") for b in antwort.get("content", []) if b.get("type") == "text")
    d = json.loads(re.search(r"\{.*\}", roh, re.S)[0])
    return d.get("dateien") or {}, str(d.get("produkt") or "")
