"""G-Code-Dienst (läuft im CT 111 „hub“): listet /srv/claude/GCodes und schickt eine Datei an Drucker1 oder Drucker2."""
import base64
import json
import re
import urllib.parse
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ORDNER = Path("/srv/claude/GCodes")
PORT = 8793
DRUCKER = {"Drucker1": "http://192.0.2.33:7125", "Drucker2": "http://192.0.2.24:7125"}


def liste():
    treffer = [p for p in ORDNER.rglob("*.gcode")
               if not any(t.startswith(".") for t in p.relative_to(ORDNER).parts)]
    return [{"name": p.relative_to(ORDNER).as_posix(), "zeit": p.stat().st_mtime, "mb": round(p.stat().st_size / 1e6, 1)}
            for p in sorted(treffer, key=lambda p: -p.stat().st_mtime)]


def drucken(drucker, datei):
    basis = DRUCKER[drucker]
    pfad = (ORDNER / datei).resolve()
    if ORDNER.resolve() not in pfad.parents or pfad.suffix.lower() != ".gcode" or not pfad.is_file():
        raise ValueError("Datei nicht gefunden")
    with urllib.request.urlopen(basis + "/printer/objects/query?print_stats&webhooks", timeout=5) as r:
        s = json.load(r)["result"]["status"]
    if s["webhooks"]["state"] != "ready":
        raise ValueError("Klipper ist nicht bereit")
    if s["print_stats"]["state"] in ("printing", "paused"):
        raise ValueError("Es läuft schon ein Druck")
    grenze = uuid.uuid4().hex
    name = pfad.name.replace('"', "_")
    koerper = b"".join([
        f'--{grenze}\r\nContent-Disposition: form-data; name="print"\r\n\r\ntrue\r\n'.encode(),
        f'--{grenze}\r\nContent-Disposition: form-data; name="file"; filename="{name}"\r\n'
        f"Content-Type: application/octet-stream\r\n\r\n".encode(),
        pfad.read_bytes(),
        f"\r\n--{grenze}--\r\n".encode()])
    anfrage = urllib.request.Request(basis + "/server/files/upload", koerper,
                                     {"Content-Type": f"multipart/form-data; boundary={grenze}"})
    with urllib.request.urlopen(anfrage, timeout=600) as r:
        antwort = json.load(r)
    if not antwort.get("print_started"):
        raise ValueError("Hochgeladen, aber der Druck wurde nicht gestartet")
    return {"ok": True}


def pfad_von(name):
    pfad = (ORDNER / name).resolve()
    if ORDNER.resolve() not in pfad.parents or pfad.suffix.lower() != ".gcode" or not pfad.is_file():
        raise ValueError("Datei nicht gefunden")
    return pfad


def vorschau(pfad):
    """Größtes eingebettetes PNG aus den ersten Kommentarzeilen."""
    with open(pfad, "rb") as f:
        kopf = f.read(600_000).decode("latin-1")
    treffer = re.findall(r"; thumbnail begin (\d+)x\d+ \d+\r?\n(.*?); thumbnail end", kopf, re.S)
    if not treffer:
        return None
    daten = max(treffer, key=lambda t: int(t[0]))[1]
    return base64.b64decode("".join(z.lstrip("; ").strip() for z in daten.splitlines()))


class Anfrage(BaseHTTPRequestHandler):
    def sende(self, status, daten):
        k = json.dumps(daten).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(k)))
        self.end_headers()
        self.wfile.write(k)

    def do_GET(self):
        if self.path == "/liste":
            return self.sende(200, {"result": liste()})
        teil = urllib.parse.urlsplit(self.path)
        if teil.path in ("/datei", "/bild"):
            try:
                pfad = pfad_von(urllib.parse.parse_qs(teil.query)["name"][0])
                daten = vorschau(pfad) if teil.path == "/bild" else pfad.read_bytes()
                if daten:
                    self.send_response(200)
                    self.send_header("Content-Type", "image/png" if teil.path == "/bild" else "application/octet-stream")
                    self.send_header("Content-Length", str(len(daten)))
                    self.end_headers()
                    return self.wfile.write(daten)
            except Exception:
                pass
        self.sende(404, {"error": {"message": "unbekannt"}})

    def do_POST(self):
        try:
            # Nur JSON: fremde Webseiten können das nicht ohne Vorabfrage senden, die hier nie erlaubt wird.
            if self.path != "/drucken" or self.headers.get_content_type() != "application/json":
                return self.sende(404, {"error": {"message": "unbekannt"}})
            d = json.loads(self.rfile.read(min(int(self.headers.get("Content-Length", 0)), 4096)))
            self.sende(200, {"result": drucken(d["drucker"], d["datei"])})
        except Exception as e:
            self.sende(400, {"error": {"message": str(e)}})


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", PORT), Anfrage).serve_forever()
