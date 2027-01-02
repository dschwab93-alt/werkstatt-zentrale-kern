"""Werkstatt-Zentrale: lokaler Server für Part-DB, Grocy, Spoolman und den Etikettendruck.

Liefert die Oberfläche (web/) aus und leitet API-Aufrufe an die Dienste weiter,
damit Zugangsschlüssel nicht im Browser liegen und CORS keine Rolle spielt.
Öffnet die Oberfläche als eigenes Edge-Fenster (Web Bluetooth für den D101).
"""
import ctypes
import json
import os

import browser
import intern
import einsortieren
import dateien
import drucker
import druckkosten
import esphome
import etikettki
import haabgleich
import merkmale
import assistent
import bearbeiten
import frag
import gcodes
import projekte
import spulen
import vorhaben
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

# In der EXE liegen config.json und Protokoll neben der Programmdatei, die Oberfläche steckt in der EXE.
BASE = Path(sys.executable if getattr(sys, "frozen", False) else __file__).resolve().parent
_DATEN = BASE
if getattr(sys, "frozen", False) and (_DATEN / "config.json").exists():
    BASE = _DATEN
WEB = Path(getattr(sys, "_MEIPASS", BASE)) / "web"
# Zweitrechner Werkbank: gleiche Zentrale, aber ohne Fotos; was gemeinsame Dateien im Hintergrund schreibt,
# läuft nur am Haupt-PC. Rechnereigenes (Fensterprofil, Protokoll, Ordnerliste) liegt dort lokal.
NEBEN = os.environ.get("COMPUTERNAME", "").upper() == "WERKBANK"
# Neue Version erkennen: die gebaute EXE (auf der Werkbank per Syncthing gespiegelt) ändert sich.
PROGRAMM = BASE / "Werkstatt-Zentrale.exe"


def programm_stand():
    try:
        s = PROGRAMM.stat()
        return s.st_mtime, s.st_size
    except OSError:
        return None


STAND_BEIM_START = programm_stand()


def neu_starten():
    """Nach dem Beenden wieder starten; auf der Werkbank holt das Startskript die neue EXE."""
    start = f'wscript "{PROGRAMM.parent / "Werkbank-Start.vbs"}"' if NEBEN else f'"{PROGRAMM}"'
    subprocess.Popen(f'cmd /c ping -n 5 127.0.0.1 >nul & start "" {start}', creationflags=subprocess.CREATE_NO_WINDOW,
                     env={**os.environ, "PYINSTALLER_RESET_ENVIRONMENT": "1"})
LOKAL = Path(os.environ["LOCALAPPDATA"]) / "Werkstatt-Zentrale" if NEBEN else BASE
LOKAL.mkdir(parents=True, exist_ok=True)
CONFIG_FILE = BASE / "config.json"
PORT = 8766
# 127.0.0.1 statt localhost: Windows versucht bei localhost zuerst IPv6 (::1) – das kostet
# Sekunden und lässt parallele Abrufe abbrechen. Loopback-IPs gelten für Web Bluetooth als sicher.
URL = f"http://127.0.0.1:{PORT}/"

DEFAULT_CONFIG = {
    "oberflaechen": {},
    "partdb": {"url": "", "token": ""},
    "grocy": {"url": "", "key": ""},
    "spoolman": {"url": ""},
    "anthropic": {"key": ""},
    "ha": {"url": "", "token": ""},
}
SECRETS = {("partdb", "token"), ("grocy", "key"), ("anthropic", "key"), ("ha", "token")}


def load_config():
    cfg = json.loads(json.dumps(DEFAULT_CONFIG))
    if CONFIG_FILE.exists():
        for k, v in json.loads(CONFIG_FILE.read_text(encoding="utf-8-sig")).items():
            if k == "oberflaechen":
                cfg[k] = v  # die eigene Liste ersetzt die Vorgabe ganz
            else:
                cfg.setdefault(k, {}).update(v)
    return cfg


CFG = load_config()


class HttpError(Exception):
    def __init__(self, status, body):
        text = body.get("error", body) if isinstance(body, dict) else body
        super().__init__(f"HTTP {status}: {str(text)[:300]}")
        self.status, self.body = status, body


def http(method, url, headers=None, body=None, timeout=20):
    """Gibt (Status, Content-Type, Bytes) zurück; Fehlerstatus werden durchgereicht."""
    req = urllib.request.Request(url, data=body, method=method, headers=headers or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.headers.get("Content-Type", ""), r.read()
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("Content-Type", ""), e.read()


def service_target(name, rest):
    """Ziel-URL und Header für /api/<dienst>/<rest>."""
    c = CFG.get(name, {})
    base = (c.get("url") or "").rstrip("/")
    if not base:
        raise HttpError(412, f"{name} ist in den Einstellungen nicht eingerichtet")
    if name == "partdb":
        return f"{base}/api/{rest}", {"Authorization": c.get("token", ""), "Accept": "application/json"}
    if name == "grocy":
        return f"{base}/api/{rest}", {"GROCY-API-KEY": c.get("key", ""), "Accept": "application/json"}
    if name == "spoolman":
        return f"{base}/api/v1/{rest}", {"Accept": "application/json"}
    raise HttpError(404, "unbekannter Dienst")


def call(name, method, rest, data=None):
    """JSON-Aufruf an einen Dienst (für die Hilfsfunktionen unten)."""
    url, headers = service_target(name, rest)
    body = None
    if data is not None:
        body = json.dumps(data).encode()
        headers["Content-Type"] = "application/json"
    status, _, raw = http(method, url, headers, body)
    if status >= 400:
        raise HttpError(status, raw.decode("utf-8", "replace"))
    return json.loads(raw) if raw.strip() else None


# ---------------------------------------------------------------- Part-DB

def partdb_parts():
    parts, page = [], 1
    while True:
        batch = call("partdb", "GET", f"parts?itemsPerPage=200&page={page}")
        for p in batch:
            lots = [{
                "id": l["id"],
                "amount": l.get("amount") or 0,
                "unknown": bool(l.get("instock_unknown")),
                "location": (l.get("storage_location") or {}).get("full_path", ""),
                "location_id": (l.get("storage_location") or {}).get("id"),
            } for l in (p.get("partLots") or [])]
            parts.append({
                "id": p["id"],
                "name": p.get("name", ""),
                "description": p.get("description", ""),
                "category": (p.get("category") or {}).get("full_path", ""),
                "tags": p.get("tags", ""),
                "lots": lots,
                "bild": urllib.parse.urljoin(CFG["partdb"]["url"] + "/", (p.get("master_picture_attachment") or {}).get("thumbnail_url") or ""
                                             ) if (p.get("master_picture_attachment") or {}).get("thumbnail_url") else "",
            })
        if len(batch) < 200:
            return parts
        page += 1


# ---------------------------------------------------------------- Grocy

OFF_SOURCES = [
    ("Open Food Facts", "https://world.openfoodfacts.org"),
    ("Open Beauty Facts", "https://world.openbeautyfacts.org"),
    ("Open Products Facts", "https://world.openproductsfacts.org"),
]


def lookup_openfacts(code):
    fields = "product_name,product_name_de,brands,quantity,generic_name_de,generic_name"
    for name, base in OFF_SOURCES:
        try:
            status, _, raw = http("GET", f"{base}/api/v2/product/{urllib.parse.quote(code)}.json?fields={fields}",
                                  {"User-Agent": "Werkstatt-Zentrale/1.0"}, timeout=10)
            d = json.loads(raw) if status == 200 else None
        except Exception:
            continue
        if not d or d.get("status") != 1:
            continue
        p = d.get("product", {})
        title = (p.get("product_name_de") or p.get("product_name") or "").strip()
        if title:
            return {"source": name, "name": title, "brand": (p.get("brands") or "").split(",")[0].strip(),
                    "quantity": p.get("quantity") or "",
                    "description": p.get("generic_name_de") or p.get("generic_name") or ""}
    return None


def grocy_version():
    try:
        return int(str(call("grocy", "GET", "system/info")["grocy_version"]["Version"]).split(".")[0])
    except Exception:
        return 4


def grocy_lookup(code):
    try:
        product = call("grocy", "GET", f"stock/products/by-barcode/{urllib.parse.quote(code)}")
        return {"known": True, "product": product}
    except HttpError as e:
        if e.status not in (400, 404):
            raise
    return {"known": False, "online": lookup_openfacts(code)}


def grocy_create(p):
    qu = int(p["qu_id"])
    product = {
        "name": p["name"].strip(),
        "description": p.get("description", ""),
        "location_id": int(p["location_id"]),
        "qu_id_purchase": qu,
        "qu_id_stock": qu,
        "default_best_before_days": int(p.get("default_best_before_days") or 0),
    }
    if grocy_version() >= 4:
        product["qu_id_consume"] = qu
        product["qu_id_price"] = qu
    else:
        product["qu_factor_purchase_to_stock"] = 1
    pid = int(call("grocy", "POST", "objects/products", product)["created_object_id"])
    if p.get("barcode"):
        call("grocy", "POST", "objects/product_barcodes",
             {"product_id": pid, "barcode": p["barcode"], "note": "Werkstatt-Zentrale"})
    return {"id": pid}


# ---------------------------------------------------------------- HTTP

FENSTER = []
EXTERN = []  # von außen geöffnete STL/3MF (nur diese darf die 3D-Ansicht lesen)


def zeige_extern(pfad):
    p = Path(pfad).resolve()
    if p.suffix.lower() not in dateien.MODELL or not p.is_file():
        raise ValueError("Nur STL oder 3MF")
    EXTERN.append(str(p))
    if FENSTER:
        FENSTER[0].restore()
        FENSTER[0].evaluate_js(f"Dateien.extern({json.dumps(str(p))})")
    return {"ok": True}

# Weboberflächen, die die Zentrale öffnen darf (nur diese festen Adressen).
ZIELE = {
    "esphome": ("ESPHome", esphome.BUILDER),  # läuft auf diesem PC, nicht mehr in Home Assistant
    "ha": ("Home Assistant", "http://192.0.2.3:8123"),
    "spoolman": ("Spoolman", "http://192.0.2.16:7912"),
    "partdb": ("Part-DB", "http://192.0.2.17"),
    "drucker2": ("Drucker2", "http://192.0.2.24"),
    "drucker1": ("Drucker1", "http://192.0.2.33"),
    "proxmox": ("Proxmox", "https://192.0.2.2:8006"),
    "unifi": ("UniFi", "https://192.0.2.1"),
}


def oeffnen(ziel):
    titel, url = ZIELE[ziel]
    if ziel == "esphome":
        esphome.builder()
    if FENSTER:
        intern.ZEIGE(url)  # alles bleibt in der Zentrale, kein zweites Fenster
    else:
        webbrowser.open(url)
    return {"ok": True}


def assistent_werkzeuge():
    """Was der Assistent in der Zentrale tun darf: lesen, öffnen, Dialoge vorbereiten."""
    def spulen(text):
        with urllib.request.urlopen(CFG["spoolman"]["url"].rstrip("/") + "/api/v1/spool", timeout=10) as r:
            roh = json.loads(r.read())
        return frag.passt([{"nummer": s["id"], "hersteller": (s["filament"].get("vendor") or {}).get("name", ""),
                            "material": s["filament"].get("material", ""), "name": s["filament"].get("name", ""),
                            "rest_g": round(s.get("remaining_weight") or 0), "ort": s.get("location", "")}
                           for s in roh], text), None

    def orca(produkt, drucker):
        p = next((x for x in dateien.liste()["produkte"] if f"{x['kategorie']}/{x['name']}" == produkt), None)
        if not p:
            raise ValueError("Produkt nicht gefunden, erst dateien_suchen")
        return dateien.orca(drucker, [f"{produkt}/{d}" for d in p["dateien"]], "ersteller"), None

    return {
        "bauteile_suchen": lambda text: (frag.passt(partdb_parts(), text), None),
        "spulen_suchen": spulen,
        "dateien_suchen": lambda text: (frag.passt(dateien.liste()["produkte"], text), None),
        "in_orca_oeffnen": orca,
        "modelle_suchen": lambda begriff: (browser.oeffnen(FENSTER[0] if FENSTER else None,
                                                           lambda: CFG["anthropic"]["key"], begriff), None),
        "reiter_zeigen": lambda name: ("angezeigt", {"typ": "reiter", "name": name}),
        "bauteil_eintragen": lambda bezeichnung, beschreibung: (
            "Dialog ist offen, Nutzer bestätigt selbst", {"typ": "bauteil", "name": bezeichnung, "beschreibung": beschreibung}),
        "kiste_einlagern": lambda kiste, inhalt: (
            "Dialog ist offen, Nutzer bestätigt selbst", {"typ": "kiste", "kiste": kiste, "inhalt": inhalt}),
        "spulen_in_box": lambda satz: ("an den Box-Assistenten übergeben", {"typ": "spulenbox", "satz": satz}),
    }


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(WEB), **kwargs)

    def setup(self):
        # Große Antworten in Stücken senden: am Stück bricht Windows sie hier gelegentlich ab (Connection reset).
        super().setup()
        roh = self.wfile.write

        def in_stuecken(daten):
            sicht = memoryview(daten)
            for i in range(0, len(sicht), 65536):
                roh(sicht[i:i + 65536])
            return len(sicht)

        self.wfile.write = in_stuecken

    def log_message(self, *args):
        pass

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def send_json(self, code, data):
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def route(self, method):
        path = urllib.parse.urlsplit(self.path)
        p = path.path
        try:
            if p == "/api/settings" and method == "GET":
                return self.send_json(200, {
                    s: {k: (bool(v) if (s, k) in SECRETS or s == "esphome" else v) for k, v in c.items()} for s, c in CFG.items()})
            if p == "/api/settings" and method == "POST":
                new = json.loads(self.body() or b"{}")
                if "oberflaechen" in new:
                    CFG["oberflaechen"] = {str(n).strip(): str(u).strip() for n, u in new.pop("oberflaechen").items()
                                           if str(u).strip().startswith(("http://", "https://"))}
                for s, c in new.items():
                    for k, v in c.items():
                        if ((s, k) in SECRETS or s == "esphome") and not v:
                            continue  # leer = Schlüssel behalten
                        CFG.setdefault(s, {})[k] = v.strip() if isinstance(v, str) else v
                CONFIG_FILE.write_text(json.dumps(CFG, indent=2, ensure_ascii=False), encoding="utf-8")
                return self.send_json(200, {"ok": True})
            if p == "/api/drucker/strom":
                # Nur EINschalten (die Skripte aus Home Assistant); ausgeschaltet wird nie, wegen laufender Drucke.
                if method == "POST":
                    if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                        raise HttpError(403, "nicht erlaubt")
                    name = json.loads(self.body()).get("drucker")
                else:
                    name = dict(urllib.parse.parse_qsl(path.query)).get("drucker")
                if name not in ("drucker1", "drucker2"):
                    raise HttpError(404, "unbekannter Drucker")
                ha = CFG["ha"]
                if not ha["token"]:
                    return self.send_json(200, {"bereit": False})
                kopf = {"Authorization": f"Bearer {ha['token']}", "Content-Type": "application/json"}
                basis = ha["url"].rstrip("/")
                if method == "POST":
                    status = http("POST", f"{basis}/api/services/script/turn_on", kopf,
                                  json.dumps({"entity_id": f"script.{name}_einschalten"}).encode())[0]
                    if status != 200:
                        raise HttpError(502, {"error": f"Einschalten fehlgeschlagen (HTTP {status})"})
                schalter = "switch.drucker1_gesamt" if name == "drucker1" else "switch.drucker2_steckdose"
                status, _, antwort = http("GET", f"{basis}/api/states/{schalter}", kopf, timeout=8)
                if status != 200:
                    raise HttpError(502, {"error": "Home Assistant lehnt ab – Token prüfen" if status == 401 else f"Home Assistant: HTTP {status}"})
                return self.send_json(200, {"bereit": True, "an": json.loads(antwort)["state"] == "on"})
            if p == "/api/partdb-parts":
                return self.send_json(200, {"url": CFG["partdb"]["url"], "parts": partdb_parts()})
            if p.startswith("/api/grocy-lookup/"):
                return self.send_json(200, grocy_lookup(urllib.parse.unquote(p.rsplit("/", 1)[1])))
            if p == "/api/grocy-create" and method == "POST":
                return self.send_json(200, grocy_create(json.loads(self.body())))
            if p == "/api/log" and method == "POST":
                with open(LOKAL / "druck.log", "a", encoding="utf-8") as f:
                    f.writelines(l + "\n" for l in json.loads(self.body() or b"[]"))
                return self.send_json(200, {"ok": True})
            if p == "/api/mobile-setup" and method == "GET":
                # Inhalt des Einrichtungs-QR für die Android-App „Part-DB“ (Adresse + Token)
                c = CFG.get("partdb", {})
                if not c.get("url") or not c.get("token"):
                    raise HttpError(412, "Part-DB ist in den Einstellungen nicht eingerichtet")
                return self.send_json(200, {"code": "partdbmobil:" + json.dumps(
                    {"url": c["url"], "token": c["token"]}, ensure_ascii=False)})
            if p == "/api/neu" and method == "GET":
                stand = programm_stand()
                return self.send_json(200, {"neu": bool(getattr(sys, "frozen", False) and stand and stand != STAND_BEIM_START)})
            if p in ("/api/quit", "/api/neustart") and method == "POST":
                if p == "/api/neustart":
                    if self.headers.get("Origin") != URL.rstrip("/"):
                        raise HttpError(403, "nicht erlaubt")
                    neu_starten()
                self.send_json(200, {"ok": True})
                if FENSTER:
                    threading.Timer(0.3, FENSTER[0].destroy).start()
                else:
                    threading.Thread(target=self.server.shutdown, daemon=True).start()
                return
            if p == "/api/app" and method == "GET":
                return self.send_json(200, {"nativ": bool(FENSTER)})
            if p in ("/api/gcode/bild", "/api/gcode/datei") and method == "GET":
                q = dict(urllib.parse.parse_qsl(path.query))
                bild = p.endswith("bild")
                try:
                    daten = (gcodes.bild if bild else gcodes.inhalt)(q.get("quelle", ""), q.get("datei", ""))
                except Exception:
                    daten = None
                if not daten:
                    raise HttpError(404, "nicht gefunden")
                self.send_response(200)
                self.send_header("Content-Type", "image/png" if bild else "application/octet-stream")
                if not bild:
                    name = q["datei"].rsplit("/", 1)[-1]
                    self.send_header("Content-Disposition", "attachment; filename*=UTF-8''" + urllib.parse.quote(name))
                self.send_header("Content-Length", str(len(daten)))
                self.end_headers()
                return self.wfile.write(daten)
            if p == "/api/gcode/orca" and method == "POST":
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                d = json.loads(self.body())
                return self.send_json(200, gcodes.orca(d["quelle"], d["datei"]))
            if p == "/api/rechner":
                return self.send_json(200, {"fotos": not NEBEN})
            if p == "/api/ordnung":  # selbst gezogene Reihenfolge der Reiter
                datei = BASE / "ordnung.json"
                alt = json.loads(datei.read_text(encoding="utf-8")) if datei.exists() else {}
                if method == "POST":
                    alt.update(json.loads(self.body()))
                    datei.write_text(json.dumps(alt, ensure_ascii=False, indent=1), encoding="utf-8")
                return self.send_json(200, alt)
            if p.startswith("/api/3d/"):
                q = dict(urllib.parse.parse_qsl(path.query))
                was = p[len("/api/3d/"):]
                if method == "GET" and was == "liste":
                    return self.send_json(200, dateien.liste())
                merk = BASE / "merkmale.json"
                if method == "GET" and was == "extras":
                    return self.send_json(200, {"merk": merkmale.laden(merk), "drucke": merkmale.drucke()})
                if method == "GET" and was == "doppelt":
                    return self.send_json(200, merkmale.doppelt())
                if method == "POST" and was == "extern-uebernehmen":
                    if self.headers.get("Origin") != URL.rstrip("/"):
                        raise HttpError(403, "nicht erlaubt")
                    pfad = json.loads(self.body())["pfad"]
                    if pfad not in EXTERN:
                        raise HttpError(404, "Datei nicht freigegeben")
                    return self.send_json(200, dateien.kopie_hinein(Path(pfad)))
                if method == "GET" and was in ("netz", "extern"):
                    try:
                        if was == "extern" and q["pfad"] not in EXTERN:
                            raise ValueError("Datei nicht freigegeben")
                        inhalt = dateien.netz(Path(q["pfad"]) if was == "extern" else dateien._pfad(q["pfad"]))
                    except (ValueError, OSError, zipfile.BadZipFile) as e:
                        raise HttpError(404, {"error": str(e)})
                    self.send_response(200)
                    self.send_header("Content-Type", "model/stl")
                    self.send_header("Content-Length", str(len(inhalt)))
                    self.end_headers()
                    return self.wfile.write(inhalt)
                if method == "GET" and was == "bild":
                    typ, inhalt = dateien.bild(q["pfad"])
                    self.send_response(200)
                    self.send_header("Content-Type", typ)
                    self.send_header("Content-Length", str(len(inhalt)))
                    self.end_headers()
                    return self.wfile.write(inhalt)
                # Ändern nur aus der eigenen Oberfläche
                if method != "POST" or self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                try:
                    if was == "editor-export":
                        daten = self.body()
                        if not daten:
                            raise ValueError("Leerer Export")
                        return self.send_json(200, dateien.editor_ablegen(q.get("name", ""), q.get("zu", ""), daten))
                    if was == "eingang":
                        return self.send_json(200, dateien.eingang(q["name"], self.body(), CFG["anthropic"]["key"]))
                    if was == "merkmal":
                        return self.send_json(200, merkmale.setzen(merk, **json.loads(self.body())))
                    if was == "zeige":
                        return self.send_json(200, zeige_extern(json.loads(self.body())["pfad"]))
                    if was == "browser":
                        return self.send_json(200, browser.oeffnen(FENSTER[0] if FENSTER else None, lambda: CFG["anthropic"]["key"]))
                    tun = {"bearbeiten": bearbeiten.bearbeiten, "ablegen": dateien.ablegen, "verschieben": dateien.verschieben, "kopieren": dateien.kopieren,
                           "entfernen": dateien.entfernen, "oeffnen": dateien.oeffnen, "orca": dateien.orca, "merken": dateien.merken, "vorschau": dateien.vorschau}[was]
                    daten_neu = json.loads(self.body())
                    erg = tun(**daten_neu)
                    if was == "verschieben":  # Schlagwörter und Stern ziehen mit um
                        merkmale.umziehen(merk, daten_neu["alt"], f"{daten_neu['kategorie']}/{daten_neu['produkt']}")
                    return self.send_json(200, erg)
                except (ValueError, OSError, zipfile.BadZipFile) as e:
                    raise HttpError(400, {"error": str(e)})
            if p == "/api/rolle" and method == "GET":
                return self.send_json(200, spulen.rolle())
            if p == "/api/nas-gcodes":
                dienst = "http://192.0.2.14:8793"
                if method == "GET":
                    status, _, antwort = http("GET", dienst + "/liste", {}, timeout=8)
                else:
                    if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                        raise HttpError(403, "nicht erlaubt")
                    status, _, antwort = http("POST", dienst + "/drucken", {"Content-Type": "application/json"}, self.body(), timeout=600)
                d = json.loads(antwort)
                if status >= 400:
                    raise HttpError(status, d["error"]["message"])
                return self.send_json(200, d["result"])
            if p.startswith("/api/drucker/"):
                teile = [urllib.parse.unquote(x) for x in p.split("/")[3:]]
                if method == "GET":
                    return self.send_json(200, drucker.details(teile[0]))
                # Steuern nur aus der eigenen Oberfläche (keine fremde Webseite über localhost)
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                d = json.loads(self.body())
                return self.send_json(200, drucker.aktion(teile[0], d.get("was"), d.get("wert"), d.get("achse")))
            if p.startswith("/api/esphome/log/") and method == "GET":
                name = p.rsplit("/", 1)[1]
                if name not in [x["name"] for x in esphome.projekte(False)]:
                    raise HttpError(404, "Unbekanntes Gerät")
                return self.send_json(200, esphome.protokoll(name, CFG.get("esphome", {}).get(name) or esphome.schluessel_aus_yaml(name)))
            if p == "/api/esphome/auftrag":
                if method == "GET":
                    return self.send_json(200, esphome.stand())
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                d = json.loads(self.body())
                try:
                    return self.send_json(200, esphome.starten(d.get("id"), d.get("aktion"), d.get("ziel") or "", d.get("bestaetigt") is True))
                except ValueError as e:
                    raise HttpError(400, str(e))
            if p.startswith("/api/esphome/yaml/") and method == "GET":
                try:
                    return self.send_json(200, {"text": esphome.yaml_text(urllib.parse.unquote(p.rsplit("/", 1)[1]))})
                except (ValueError, OSError) as e:
                    raise HttpError(404, {"error": str(e)})
            if p == "/api/esphome/builder" and method == "POST":
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                try:
                    return self.send_json(200, esphome.builder())
                except (ValueError, OSError) as e:
                    raise HttpError(400, str(e))
            if p == "/api/esphome" and method == "GET":
                return self.send_json(200, esphome.projekte())
            if p == "/api/fenster" and method == "POST":
                if self.headers.get("Origin") != URL.rstrip("/"):
                    raise HttpError(403, "nicht erlaubt")
                return self.send_json(200, oeffnen(json.loads(self.body())["ziel"]))
            if p == "/api/druckkosten" and method == "GET":
                return self.send_json(200, druckkosten.liste())
            if p == "/api/drucker" and method == "GET":
                return self.send_json(200, drucker.alle())
            if p == "/api/leser" and method == "GET":
                return self.send_json(200, spulen.leser_status())
            if p == "/api/fotos" and method == "POST":
                if self.headers.get("Origin") != URL.rstrip("/"):
                    raise HttpError(403, "nicht erlaubt")
                return self.send_json(200, fotos_starten())
            if p == "/api/editor" and method == "POST":
                return self.send_json(200, editor_starten())
            if p == "/api/jarvis/stimme" and method == "POST":
                # nur Vorlesen: dieselbe HA-Stimme wie Jarvis, sonst wird nichts in HA ausgelöst
                if self.headers.get("Origin") != URL.rstrip("/"):
                    raise HttpError(403, "nicht erlaubt")
                ha = CFG["ha"]
                kopf = {"Authorization": f"Bearer {ha['token']}", "Content-Type": "application/json"}
                status, _, antwort = http("POST", ha["url"].rstrip("/") + "/api/tts_get_url", kopf, json.dumps({
                    "engine_id": "tts.home_assistant_cloud", "message": json.loads(self.body())["text"],
                    "language": "de-DE", "options": {"voice": "ConradNeural"}}).encode(), timeout=15)
                if status != 200:
                    raise HttpError(502, "Stimme nicht erreichbar")
                return self.send_json(200, {"url": json.loads(antwort)["url"]})
            if p == "/api/etiketten-ki" and method == "POST":
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                if not CFG["anthropic"]["key"]:
                    raise HttpError(400, "Kein Claude-Schlüssel in den Einstellungen")
                d = json.loads(self.body())
                return self.send_json(200, etikettki.erzeugen(CFG["anthropic"]["key"], d.get("bild"), d.get("ansage", ""), d.get("liste")))
            if p == "/api/diktat" and method == "POST":
                # drückt Win+H (Windows-Spracheingabe) für das angeklickte Feld
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                taste = ctypes.windll.user32.keybd_event
                for code, los in ((0x5B, 0), (0x48, 0), (0x48, 2), (0x5B, 2)):
                    taste(code, 0, los, 0)
                return self.send_json(200, {"ok": True})
            if p == "/api/browser" and method == "POST":
                if self.headers.get("Origin") != URL.rstrip("/"):
                    raise HttpError(403, "nicht erlaubt")
                d = json.loads(self.body())
                adresse = str(d.get("adresse") or "").strip()
                if adresse and not adresse.lower().startswith(("http://", "https://", "file:///")):
                    punkt = " " not in adresse and "." in adresse
                    adresse = "https://" + adresse if punkt else "https://duckduckgo.com/?q=" + urllib.parse.quote(adresse)
                rahmen = d.get("rahmen")
                if rahmen:
                    rahmen = [float(v) for v in rahmen]
                if d.get("wer") == "ha":  # Adresse aus den Einstellungen, gilt ab dem Öffnen des Reiters
                    if not CFG["ha"].get("url"):
                        raise HttpError(412, "Home Assistant: Adresse unter Einstellungen eintragen")
                    browser.HA = CFG["ha"]["url"].rstrip("/")
                wer = str(d.get("wer") or "")
                if wer.startswith("g:"):
                    if wer[2:] not in CFG["oberflaechen"]:
                        raise HttpError(404, "Oberfläche nicht eingerichtet")
                    browser.ADRESSEN[wer] = CFG["oberflaechen"][wer[2:]]
                else:
                    wer = "ha" if wer == "ha" else "browser"
                return self.send_json(200, browser.einbetten(
                    FENSTER[0] if FENSTER else None, lambda: CFG["anthropic"]["key"], str(LOKAL / "profil-browser"),
                    adresse, str(d.get("aktion") or ""), rahmen,
                    wer=wer, frei=d.get("frei") is True))
            if p == "/api/vorhaben" or p.startswith("/api/vorhaben/"):
                merk = BASE / "vorhaben.json"
                if p == "/api/vorhaben" and method == "GET":
                    return self.send_json(200, vorhaben.liste(merk))
                if method == "GET" and p.startswith(("/api/vorhaben/inhalt/", "/api/vorhaben/datei/", "/api/vorhaben/netz/")):
                    was, pid, pfad = (p[len("/api/vorhaben/"):] + "/").split("/", 2)
                    try:
                        if was == "inhalt":
                            return self.send_json(200, vorhaben.inhalt(merk, pid.rstrip("/")))
                        ziel = vorhaben.datei(merk, pid, urllib.parse.unquote(pfad.rstrip("/")))
                    except (StopIteration, ValueError, OSError):
                        raise HttpError(404, "Datei nicht gefunden")
                    daten = dateien.netz(ziel) if was == "netz" else ziel.read_bytes()
                    self.send_response(200)
                    self.send_header("Content-Type", vorhaben.ordnerteil.TYPEN.get(ziel.suffix.lower(), "application/octet-stream"))
                    self.send_header("Content-Length", str(len(daten)))
                    self.end_headers()
                    return self.wfile.write(daten)
                if method != "POST" or self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                was = p.rsplit("/", 1)[-1]
                if was not in ("neu", "einlesen", "haken", "teil", "teilweg", "suchen", "waehlen",
                               "dateioeffnen", "uebernehmen", "programm", "bestand", "bilder", "zuordnen", "trefferweg", "selbst", "bibliothek", "box"):
                    raise HttpError(404, "unbekannt")
                try:
                    werte = json.loads(self.body() or b"{}")
                    if was == "dateioeffnen":  # STL/3MF zeigt die Zentrale selbst
                        ziel = vorhaben.datei(merk, **werte)
                        if ziel.suffix.lower() in dateien.MODELL:
                            EXTERN.append(str(ziel))
                            return self.send_json(200, {"extern": str(ziel)})
                    erg = getattr(vorhaben, was)(merk, **werte)
                    if was == "waehlen" and erg["seite"]:
                        if FENSTER and FENSTER[0]:
                            browser.oeffnen(FENSTER[0], lambda: CFG["anthropic"]["key"], seite=erg["seite"])
                        else:
                            webbrowser.open(erg["seite"])
                    return self.send_json(200, erg)
                except StopIteration:
                    raise HttpError(404, "Projekt oder Teil nicht gefunden")
                except (ValueError, OSError, KeyError, zipfile.BadZipFile) as e:
                    raise HttpError(400, str(e))
            if p == "/api/projekte" or p.startswith("/api/projekte/"):
                merk = LOKAL / "projekte.json"
                if p == "/api/projekte" and method == "GET":
                    return self.send_json(200, projekte.stand(merk))
                if p == "/api/projekte/bild" and method == "GET":
                    q = dict(urllib.parse.parse_qsl(path.query))
                    try:
                        typ, inhalt = projekte.vorschaubild(merk, q["pfad"], q["gruppe"], q.get("datei", ""))
                    except (ValueError, OSError, zipfile.BadZipFile) as e:
                        raise HttpError(404, {"error": str(e)})
                    self.send_response(200)
                    self.send_header("Content-Type", typ)
                    self.send_header("Content-Length", str(len(inhalt)))
                    self.end_headers()
                    return self.wfile.write(inhalt)
                if method != "POST" or self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                try:
                    if p.endswith("/suchen"):
                        return self.send_json(200, projekte.starten(merk))
                    funktion = projekte.loeschen if p.endswith("/loeschen") else projekte.oeffnen
                    return self.send_json(200, funktion(merk, **json.loads(self.body())))
                except (ValueError, OSError) as e:
                    raise HttpError(400, {"error": str(e)})
            if p == "/api/frage" and method == "POST":
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                key = CFG["anthropic"]["key"]
                if not key:
                    raise HttpError(400, {"error": "In den Einstellungen fehlt der Anthropic-Schlüssel"})
                try:
                    return self.send_json(200, frag.fragen(key, json.loads(self.body())["verlauf"], assistent_werkzeuge()))
                except (ValueError, OSError) as e:
                    raise HttpError(400, {"error": str(e)})
            if p == "/api/assistent" and method == "POST":
                # kostet Geld: nur aus der eigenen Oberfläche
                if self.headers.get("Origin") != URL.rstrip("/") or self.headers.get("Host") != f"127.0.0.1:{PORT}":
                    raise HttpError(403, "nicht erlaubt")
                key = CFG["anthropic"]["key"]
                if not key:
                    raise HttpError(412, "Anthropic-Schlüssel fehlt (Einstellungen)")
                return self.send_json(200, assistent.verstehen(key, CFG["spoolman"]["url"], json.loads(self.body())["text"]))
            if p in ("/api/spool-sync", "/api/print") and method == "POST":
                # nur die eigene Oberfläche darf drucken/abgleichen
                if self.headers.get("Origin") not in (None, URL.rstrip("/")):
                    raise HttpError(403, "nicht erlaubt")
                if p == "/api/spool-sync":
                    return self.send_json(200, spulen.abgleich(CFG["spoolman"]["url"]))
                d = json.loads(self.body())
                return self.send_json(200, spulen.drucken(d["jobs"], d.get("density", 2)))
            # Durchreichen: /api/<dienst>/<rest>
            parts = p.split("/", 3)
            if len(parts) == 4 and parts[1] == "api" and parts[2] in ("partdb", "grocy", "spoolman"):
                url, headers = service_target(parts[2], parts[3] + (f"?{path.query}" if path.query else ""))
                data = self.body() if method in ("POST", "PUT", "PATCH") else None
                if data is not None:
                    headers["Content-Type"] = self.headers.get("Content-Type", "application/json")
                status, ctype, raw = http(method, url, headers, data)
                self.send_response(status)
                self.send_header("Content-Type", ctype or "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            if method == "GET":
                return super().do_GET()
            self.send_error(404)
        except HttpError as e:
            self.send_json(e.status if e.status >= 400 else 502, {"error": str(e)})
        except Exception as e:
            self.send_json(502, {"error": f"{type(e).__name__}: {e}"})

    def do_GET(self): self.route("GET")
    def do_POST(self): self.route("POST")
    def do_PUT(self): self.route("PUT")
    def do_PATCH(self): self.route("PATCH")
    def do_DELETE(self): self.route("DELETE")


def open_window():
    subprocess.Popen(["cmd", "/c", "start", "", "msedge", f"--app={URL}", "--start-maximized"],
                     creationflags=subprocess.CREATE_NO_WINDOW)


EDITOR_SERVER = Path(r"C:\Werkstatt\_werkstatt\sketchforge\apps\web\.next\standalone\apps\web\server.js")
EDITOR_PORT = 8767
EDITOR = []  # der von uns gestartete Node-Prozess
EDITOR_SPERRE = threading.Lock()


def _offen(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


def editor_starten():
    """3D-Editor (SketchForge, AGPL) bei Bedarf starten, nur auf diesem PC erreichbar."""
    with EDITOR_SPERRE:
        if not _offen(EDITOR_PORT):
            if not EDITOR_SERVER.is_file():
                raise ValueError("3D-Editor ist nicht gebaut: " + str(EDITOR_SERVER))
            umgebung = dict(os.environ, HOSTNAME="127.0.0.1", PORT=str(EDITOR_PORT), NEXT_TELEMETRY_DISABLED="1")
            EDITOR[:] = [subprocess.Popen(["node", str(EDITOR_SERVER)], cwd=EDITOR_SERVER.parent, env=umgebung,
                                          stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                                          creationflags=subprocess.CREATE_NO_WINDOW)]
            for _ in range(60):
                if _offen(EDITOR_PORT):
                    break
                time.sleep(0.25)
            else:
                raise ValueError("3D-Editor startet nicht (ist Node.js installiert?)")
    return {"url": f"http://127.0.0.1:{EDITOR_PORT}/"}


def fotos_starten():
    """digiKam (Open Source, lokal) öffnen, portabel unter C:\\Werkstatt\\digiKam oder normal installiert."""
    orte = [*Path("C:/Werkstatt/digiKam").rglob("digikam.exe"), Path("C:/Program Files/digiKam/digikam.exe")]
    exe = next((p for p in orte if p.is_file()), None)
    if not exe:
        raise ValueError("digiKam ist noch nicht installiert (erwartet unter C:\\Werkstatt\\digiKam)")
    subprocess.Popen([str(exe)], cwd=exe.parent)
    return {"ok": True}


def main():
    datei = next((a for a in sys.argv[1:] if a.lower().endswith(dateien.MODELL) and Path(a).is_file()), None)
    with socket.socket() as s:  # läuft schon -> nur Fenster öffnen bzw. Datei dorthin geben
        if s.connect_ex(("127.0.0.1", PORT)) == 0:
            if not datei:
                # das vorhandene Fenster nach vorn holen statt ein zweites zu öffnen
                fenster = ctypes.windll.user32.FindWindowW(None, "Werkstatt-Zentrale")
                if not fenster:
                    return open_window()
                ctypes.windll.user32.ShowWindow(fenster, 9)
                return ctypes.windll.user32.SetForegroundWindow(fenster)
            anfrage = urllib.request.Request(f"{URL}api/3d/zeige", json.dumps({"pfad": str(Path(datei).resolve())}).encode(),
                                             {"Origin": URL.rstrip("/"), "Content-Type": "application/json"})
            urllib.request.urlopen(anfrage, timeout=20).close()
            return
    # Standard-Warteschlange (5) ist zu klein: Windows setzt sonst parallele Abrufe zurück.
    ThreadingHTTPServer.request_queue_size = 64
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    if not NEBEN:
        pass  # Hintergrunddienste erst nach der Anpassung einschalten (siehe CLAUDE.md)
    intern.ZEIGE = lambda url: (FENSTER[0].evaluate_js(f"surfe({json.dumps(url)})") if FENSTER else os.startfile(url))
    dateien.CAD_NEU = lambda: projekte.starten(LOKAL / "projekte.json")
    if "--no-window" in sys.argv:
        return server.serve_forever()
    try:
        import webview  # eigenes Programmfenster (in der EXE immer vorhanden)
    except ImportError:
        open_window()
        return server.serve_forever()
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser.vorbereiten()
    FENSTER.append(webview.create_window("Werkstatt-Zentrale", URL, maximized=True))

    def alles_zu():  # sonst hält ein Nebenfenster das Programm unsichtbar am Leben
        for w in list(webview.windows):
            if w is not FENSTER[0]:
                w.destroy()

    FENSTER[0].events.closed += alles_zu
    if datei:
        def beim_start():
            FENSTER[0].events.loaded.wait(30)
            time.sleep(1)
            zeige_extern(datei)
        threading.Thread(target=beim_start, daemon=True).start()
    webview.settings["ALLOW_DOWNLOADS"] = True  # Export aus dem 3D-Editor
    webview.start(private_mode=False, storage_path=str(LOKAL / "profil"))
    for p in EDITOR:
        p.terminate()
    server.shutdown()


if __name__ == "__main__":
    main()
