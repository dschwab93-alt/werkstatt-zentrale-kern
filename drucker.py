"""Klipper-Fernsteuerung nur über die Moonraker-API. Auf dem Pi wird nichts installiert."""
import json
import urllib.error
import urllib.parse
import urllib.request

DRUCKER = {"Drucker2": "http://192.0.2.24:7125", "Drucker1": "http://192.0.2.33:7125"}


def _ruf(url, daten=None, timeout=4):
    req = urllib.request.Request(url, method="GET" if daten is None else "POST",
                                 data=None if daten is None else json.dumps(daten).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return json.loads(r.read())["result"]
    except urllib.error.HTTPError as e:
        try:
            text = json.loads(e.read())["error"]["message"]
        except Exception:
            text = f"HTTP {e.code}"
        raise RuntimeError(text) from None


def _oder(fn, sonst=None):
    try:
        return fn()
    except Exception:
        return sonst


def stand(basis):
    try:
        s = _ruf(basis + "/printer/objects/query?print_stats&virtual_sdcard&extruder&heater_bed"
                 "&toolhead&gcode_move&fan&webhooks")["status"]
    except Exception:
        return {"online": False}
    ps, gm = s.get("print_stats", {}), s.get("gcode_move", {})
    kameras = _oder(lambda: _ruf(basis + "/server/webcams/list")["webcams"], [])
    return {
        "online": True,
        "klipper": s.get("webhooks", {}).get("state"), "meldung": s.get("webhooks", {}).get("state_message"),
        "status": ps.get("state"), "datei": ps.get("filename"), "dauer": ps.get("print_duration"),
        "schicht": ps.get("info") or {}, "fortschritt": s.get("virtual_sdcard", {}).get("progress", 0),
        "duese": s.get("extruder", {}), "bett": s.get("heater_bed", {}),
        "achsen": s.get("toolhead", {}).get("homed_axes", ""), "position": gm.get("gcode_position", [0, 0, 0]),
        "tempo": gm.get("speed_factor", 1), "fluss": gm.get("extrude_factor", 1),
        "luefter": s.get("fan", {}).get("speed", 0),
        "extras": _oder(lambda: extras(basis), []),
        "spule": _oder(lambda: _ruf(basis + "/server/spoolman/spool_id").get("spool_id")),
        "kamera": next((w.get("snapshot_url") for w in kameras if w.get("enabled")), None),
    }


def alle():
    return {name: stand(basis) for name, basis in DRUCKER.items()}


def details(name):
    """Makros, Druckdateien und Konsole (seltener abgefragt)."""
    b = DRUCKER[name]
    objekte = _oder(lambda: _ruf(b + "/printer/objects/list")["objects"], [])
    dateien = _oder(lambda: _ruf(b + "/server/files/list?root=gcodes", timeout=8), [])
    konsole = _oder(lambda: _ruf(b + "/server/gcode_store?count=40")["gcode_store"], [])
    return {
        "gruppen": gruppen(b),
        "makros": sorted(o.split(" ", 1)[1] for o in objekte
                         if o.startswith("gcode_macro ") and not o.split(" ", 1)[1].startswith("_")),
        "dateien": [{"name": d["path"], "zeit": d.get("modified"), "mb": round(d.get("size", 0) / 1e6, 1)}
                    for d in sorted(dateien, key=lambda d: -d.get("modified", 0))[:60]],
        "konsole": [z["message"] for z in konsole],
    }


def _zahl(wert, von, bis):
    w = float(wert)
    if not von <= w <= bis:
        raise RuntimeError(f"Wert {w:g} außerhalb {von}…{bis}")
    return w


# Aktionen, die während eines laufenden Drucks den Druck zerstören würden.
NUR_IM_STILLSTAND = {"home", "fahren", "extrudieren", "motoren_aus", "start", "neustart", "firmware"}


def aktion(name, was, wert=None, achse=None):
    if was in ("luefter_x", "pin"):
        return schalten(name, was, achse, wert)
    b = DRUCKER[name]

    def gcode(skript, timeout=120):
        _ruf(b + "/printer/gcode/script", {"script": skript}, timeout)

    if was in NUR_IM_STILLSTAND:
        zustand = _ruf(b + "/printer/objects/query?print_stats")["status"]["print_stats"]["state"]
        if zustand in ("printing", "paused") and not (zustand == "paused" and was == "extrudieren"):
            raise RuntimeError("Während eines Drucks gesperrt.")

    if was in ("pause", "resume", "cancel"):
        _ruf(f"{b}/printer/print/{was}", {}, 60)
    elif was == "notaus":
        _ruf(b + "/printer/emergency_stop", {})
    elif was == "firmware":
        _ruf(b + "/printer/firmware_restart", {})
    elif was == "neustart":
        _ruf(b + "/printer/restart", {})
    elif was == "home":
        gcode("G28" + (f" {achse}" if achse in ("X", "Y", "Z") else ""))
    elif was == "fahren":
        if achse not in ("X", "Y", "Z"):
            raise RuntimeError("Unbekannte Achse")
        gcode(f"G91\nG1 {achse}{_zahl(wert, -100, 100):g} F{600 if achse == 'Z' else 6000}\nG90")
    elif was == "extrudieren":
        gcode(f"M83\nG1 E{_zahl(wert, -100, 100):g} F300")
    elif was == "duese":
        gcode(f"SET_HEATER_TEMPERATURE HEATER=extruder TARGET={_zahl(wert, 0, 300):g}")
    elif was == "bett":
        gcode(f"SET_HEATER_TEMPERATURE HEATER=heater_bed TARGET={_zahl(wert, 0, 120):g}")
    elif was == "tempo":
        gcode(f"M220 S{_zahl(wert, 10, 300):g}")
    elif was == "fluss":
        gcode(f"M221 S{_zahl(wert, 50, 150):g}")
    elif was == "luefter":
        gcode(f"M106 S{round(_zahl(wert, 0, 100) * 2.55)}")
    elif was == "motoren_aus":
        gcode("M84")
    elif was == "makro":
        if wert not in details(name)["makros"]:
            raise RuntimeError("Unbekanntes Makro")
        gcode(wert, 600)
    elif was == "gcode":
        gcode(str(wert))
    elif was == "start":
        _ruf(b + "/printer/print/start?filename=" + urllib.parse.quote(str(wert)), {}, 60)
    elif was == "spule":
        _ruf(b + "/server/spoolman/spool_id", {"spool_id": int(wert) if wert else None})
    else:
        raise RuntimeError("Unbekannte Aktion")
    return {"ok": True}


# ---------- Ausstattung je Drucker (Lüfter, Sensoren, Ausgänge wie in der Weboberfläche) ----------
ARTEN = ("fan_generic", "heater_fan", "controller_fan", "temperature_sensor", "temperature_fan",
         "output_pin", "filament_switch_sensor", "filament_motion_sensor")
_OBJEKTE = {}


def objekte(b):
    if b not in _OBJEKTE:
        _OBJEKTE[b] = [o for o in _ruf(b + "/printer/objects/list")["objects"]
                       if o.split(" ")[0] in ARTEN and " " in o and not o.split(" ", 1)[1].startswith("_")]
    return _OBJEKTE[b]


def extras(b):
    namen = _oder(lambda: objekte(b), [])
    if not namen:
        return []
    s = _ruf(b + "/printer/objects/query?" + "&".join(urllib.parse.quote(n) for n in namen))["status"]
    return [{"art": n.split(" ")[0], "name": n.split(" ", 1)[1], **s.get(n, {})} for n in namen]


def gruppen(b):
    """Makro-Gruppen, wie sie in Mainsail angelegt sind (falls vorhanden)."""
    w = _oder(lambda: _ruf(b + "/server/database/item?namespace=mainsail&key=macros")["value"], {})
    if w.get("mode") != "expert":
        return []
    return [{"name": g.get("name", ""), "makros": [
        {"name": m["name"], "bei": [k for k, v in (m.get("visible") or {}).items() if v]} for m in g.get("macros", [])]}
        for g in sorted(w.get("macrogroups", {}).values(), key=lambda g: g.get("name", ""))]


def schalten(name, was, teil, wert):
    """Lüfter und Ausgänge: nur Namen, die der Drucker selbst meldet."""
    b = DRUCKER[name]
    art = {"luefter_x": "fan_generic", "pin": "output_pin"}[was]
    if f"{art} {teil}" not in objekte(b):
        raise RuntimeError("Unbekannter Ausgang")
    if was == "pin":
        zustand = _ruf(b + "/printer/objects/query?print_stats")["status"]["print_stats"]["state"]
        if zustand in ("printing", "paused"):
            raise RuntimeError("Während eines Drucks gesperrt.")
        skript = f"SET_PIN PIN={teil} VALUE={1 if float(wert) else 0}"
    else:
        skript = f"SET_FAN_SPEED FAN={teil} SPEED={_zahl(wert, 0, 100) / 100:g}"
    _ruf(b + "/printer/gcode/script", {"script": skript}, 30)
    return {"ok": True}
