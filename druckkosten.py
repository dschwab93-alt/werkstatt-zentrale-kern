"""Druckkosten je Druck für Drucker1 und Drucker2 (Tafel #4).

Quellen (alle nur lesend): Moonraker-Druckhistorie, Zählerstand der Steckdose aus der
Home-Assistant-Historie, Filament und Preis aus Spoolman. Die Zählung je Druck ergibt sich aus
Start- und Endzeit in der Historie; die Zentrale muss beim Drucken nicht laufen (HA hält die
Werte rund 10 Tage). Ergebnis: druckkosten.csv (für Excel) und druecke.json.
"""
import csv
import io
import json
import math
import os
import threading
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import drucker

STROMPREIS = 0.39  # €/kWh
AB = datetime(2026, 12, 29).timestamp()  # Zählbeginn; ältere Drucke werden nicht erfasst (Nutzer)
ZAEHLER = {"Drucker1": "sensor.drucker1_energie", "Drucker2": "sensor.drucker2_energie"}
ORDNER = Path(r"C:\Werkstatt\02-3D-Druck\Druckkosten")
HA_TAGE = 9 * 86400
_SPERRE = threading.Lock()


def _json(url, kopf=None):
    with urllib.request.urlopen(urllib.request.Request(url, headers=kopf or {}), timeout=10) as r:
        return json.loads(r.read())


def _iso(t):
    return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _zaehler(ha, sensor, zeit):
    """Zählerstand zum Zeitpunkt (letzter gültiger Wert)."""
    url = (f"{ha['url']}/api/history/period/{_iso(zeit)}?filter_entity_id={sensor}"
           f"&end_time={urllib.parse.quote(_iso(zeit + 1))}&minimal_response")
    verlauf = _json(url, {"Authorization": "Bearer " + ha["token"]})
    for eintrag in reversed(verlauf[0] if verlauf else []):
        try:
            return float(eintrag["state"])
        except (ValueError, KeyError):
            pass
    return None


def kwh(ha, name, start, ende):
    if not ha.get("token") or time.time() - start > HA_TAGE:
        return None
    try:
        a, b = (_zaehler(ha, ZAEHLER[name], t) for t in (start, ende + 60))
    except (OSError, ValueError):
        return None
    return None if a is None or b is None or b < a else round(b - a, 3)


def filament(spoolman, spulen_ids, mm):
    """Name, Gramm und Kosten; Kosten sind None, solange in Spoolman kein Preis steht."""
    if not spulen_ids:
        return "", None, None
    try:
        spule = _json(f"{spoolman}/api/v1/spool/{spulen_ids[0]}")
    except (OSError, ValueError):
        return "", None, None
    f = spule["filament"]
    gramm = mm * math.pi * (f["diameter"] / 2) ** 2 * f["density"] / 1000
    preis = spule.get("price") or f.get("price")
    gewicht = f.get("weight")
    text = " ".join(x for x in ((f.get("vendor") or {}).get("name"), f.get("name")) if x)
    return text, round(gramm, 1), round(gramm * preis / gewicht, 2) if preis and gewicht else None


def _ergaenzen(d, ha, spoolman):
    """Fehlende Werte nachholen; einmal berechnete Werte bleiben unverändert."""
    if d["kwh"] is None:
        d["kwh"] = kwh(ha, d["drucker"], d["start"], d["ende"])
    if d["filament_eur"] is None:
        text, gramm, eur = filament(spoolman, d["spulen"], d["mm"])
        if gramm is not None:
            d.update(filament=text, gramm=gramm, filament_eur=eur)
    d["strom_eur"] = None if d["kwh"] is None else round(d["kwh"] * STROMPREIS, 2)
    teile = (d["strom_eur"], d["filament_eur"])
    d["gesamt_eur"] = round(sum(teile), 2) if None not in teile else None


def laden():
    try:
        return json.loads((ORDNER / "druecke.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def _zahl(x, stellen=2):
    return "" if x is None else f"{x:.{stellen}f}".replace(".", ",")


def _schreiben(datei, inhalt, kodierung):
    neu = datei.with_name(datei.name + ".neu")
    neu.write_text(inhalt, encoding=kodierung, newline="")
    os.replace(neu, datei)


def _speichern(alle):
    ORDNER.mkdir(parents=True, exist_ok=True)
    _schreiben(ORDNER / "druecke.json", json.dumps(alle, ensure_ascii=False, indent=1), "utf-8")
    puffer = io.StringIO()
    w = csv.writer(puffer, delimiter=";")
    w.writerow(["Start", "Drucker", "Druck", "Status", "Dauer (h:mm)", "kWh", "Strom €",
                "Filament", "Gramm", "Filament €", "Gesamt €"])
    for d in sorted(alle.values(), key=lambda d: d["start"]):
        minuten = round(d["dauer"] / 60)
        w.writerow([datetime.fromtimestamp(d["start"]).strftime("%d.%m.%Y %H:%M"), d["drucker"], d["druck"],
                    d["status"], f"{minuten // 60}:{minuten % 60:02d}", _zahl(d["kwh"], 3), _zahl(d["strom_eur"]),
                    d["filament"], _zahl(d["gramm"], 1), _zahl(d["filament_eur"]), _zahl(d["gesamt_eur"])])
    _schreiben(ORDNER / "druckkosten.csv", puffer.getvalue(), "utf-8-sig")


def abgleich(config_datei):
    cfg = json.loads(Path(config_datei).read_text(encoding="utf-8"))
    ha = cfg.get("ha", {})
    spoolman = cfg.get("spoolman", {}).get("url", "http://192.0.2.16:7912").rstrip("/")
    with _SPERRE:
        alle = laden()
        vorher = json.dumps(alle, sort_keys=True)
        for name, basis in drucker.DRUCKER.items():
            try:
                jobs = _json(basis + "/server/history/list?limit=50")["result"]["jobs"]
            except (OSError, ValueError, KeyError):
                continue  # Drucker aus
            for j in jobs:
                ende = j.get("end_time")
                if j.get("start_time", 0) < AB or j.get("status") != "completed" or not ende or time.time() - ende < 120:
                    continue
                spulen = next((a["value"] for a in j.get("auxiliary_data") or []
                               if a.get("name") == "spool_ids"), [])
                alle.setdefault(f"{name}:{j['job_id']}:{int(j['start_time'])}", {
                    "drucker": name, "druck": j["filename"].rsplit(".gcode", 1)[0], "status": j["status"],
                    "start": j["start_time"], "ende": ende, "dauer": j.get("total_duration") or 0,
                    "mm": j.get("filament_used") or 0, "spulen": [s for s in spulen if s],
                    "kwh": None, "filament": "", "gramm": None, "filament_eur": None})
        alle = {k: d for k, d in alle.items() if d["start"] >= AB and d["status"] == "completed"}
        for d in alle.values():
            _ergaenzen(d, ha, spoolman)
        tabelle, daten = ORDNER / "druckkosten.csv", ORDNER / "druecke.json"
        veraltet = not tabelle.exists() or tabelle.stat().st_mtime < daten.stat().st_mtime  # z. B. in Excel offen
        if veraltet or json.dumps(alle, sort_keys=True) != vorher:
            _speichern(alle)


def liste():
    return {"datei": str(ORDNER / "druckkosten.csv"), "strompreis": STROMPREIS,
            "druecke": sorted(laden().values(), key=lambda d: d["start"], reverse=True)}


def dauerlauf(config_datei, pause=300):
    def lauf():
        while True:
            try:
                abgleich(config_datei)
            except Exception as e:  # der Faden darf nie sterben (z. B. CSV in Excel geöffnet)
                print("Druckkosten:", e)
            time.sleep(pause)
    threading.Thread(target=lauf, daemon=True).start()
