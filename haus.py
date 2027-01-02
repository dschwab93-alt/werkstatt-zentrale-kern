"""Reiter Home Assistant, Unterreiter Steuerung: Räume und Geräte nativ (REST + Registry per WebSocket)."""
import base64
import json
import os
import socket
import ssl
import struct
import time
import urllib.parse
import urllib.request

# Was je Bereich geschaltet werden darf; alles andere lehnt der Server ab.
DIENSTE = {
    "light": {"toggle", "turn_on", "turn_off"}, "switch": {"toggle", "turn_on", "turn_off"},
    "input_boolean": {"toggle"}, "fan": {"toggle", "set_percentage"},
    "cover": {"open_cover", "close_cover", "stop_cover", "set_cover_position"},
    "climate": {"set_temperature", "set_hvac_mode"},
    "media_player": {"media_play_pause", "media_next_track", "media_previous_track", "volume_set", "toggle"},
    "scene": {"turn_on"}, "script": {"turn_on"}, "automation": {"toggle", "trigger"},
    "button": {"press"}, "input_button": {"press"}, "lock": {"lock", "unlock"},
    "vacuum": {"start", "pause", "return_to_base"}, "number": {"set_value"}, "input_number": {"set_value"},
    "select": {"select_option"}, "input_select": {"select_option"},
}
ZEIGEN = set(DIENSTE) | {"sensor", "binary_sensor", "person", "weather"}
MERKMALE = ("brightness", "supported_color_modes", "percentage", "current_position", "temperature",
            "current_temperature", "hvac_modes", "min_temp", "max_temp", "target_temp_step", "volume_level",
            "media_title", "media_artist", "unit_of_measurement", "device_class", "options", "min", "max", "step")
_register = {"stand": 0, "schluessel": None, "daten": None}


def _lies(s, n):
    puffer = b""
    while len(puffer) < n:
        teil = s.recv(n - len(puffer))
        if not teil:
            raise OSError("Verbindung zu Home Assistant abgebrochen")
        puffer += teil
    return puffer


def _sende(s, daten, art=1):
    """Ein WebSocket-Rahmen; vom Client immer maskiert."""
    n, maske = len(daten), os.urandom(4)
    kopf = bytes([0x80 | art])
    if n < 126:
        kopf += bytes([0x80 | n])
    elif n < 65536:
        kopf += bytes([0x80 | 126]) + struct.pack(">H", n)
    else:
        kopf += bytes([0x80 | 127]) + struct.pack(">Q", n)
    s.sendall(kopf + maske + bytes(b ^ maske[i % 4] for i, b in enumerate(daten)))


def _empfange(s):
    nachricht = b""
    while True:
        a, b = _lies(s, 2)
        n = b & 0x7F
        if n == 126:
            n = struct.unpack(">H", _lies(s, 2))[0]
        elif n == 127:
            n = struct.unpack(">Q", _lies(s, 8))[0]
        teil = _lies(s, n)
        art = a & 0x0F
        if art == 9:  # Ping
            _sende(s, teil, 10)
            continue
        if art == 8:
            raise OSError("Home Assistant hat die Verbindung geschlossen")
        if art == 10:
            continue
        nachricht += teil
        if a & 0x80:
            return json.loads(nachricht)


def _ws(url, token, befehle):
    """Meldet sich an, schickt die Befehle und liefert ihre Ergebnisse in derselben Reihenfolge."""
    u = urllib.parse.urlsplit(url)
    sicher = u.scheme == "https"
    s = socket.create_connection((u.hostname, u.port or (443 if sicher else 80)), timeout=10)
    if sicher:
        s = ssl.create_default_context().wrap_socket(s, server_hostname=u.hostname)
    with s:
        s.sendall((f"GET {u.path.rstrip('/')}/api/websocket HTTP/1.1\r\nHost: {u.netloc}\r\n"
                   "Upgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
                   f"Sec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\n\r\n").encode())
        kopf = b""
        while b"\r\n\r\n" not in kopf:  # byteweise, damit vom ersten Rahmen nichts verloren geht
            kopf += _lies(s, 1)
        if b" 101 " not in kopf.split(b"\r\n")[0]:
            raise OSError("Home Assistant nimmt keine WebSocket-Verbindung an")
        _empfange(s)  # auth_required
        _sende(s, json.dumps({"type": "auth", "access_token": token}).encode())
        if _empfange(s).get("type") != "auth_ok":
            raise OSError("Home Assistant lehnt ab – Token prüfen")
        for i, art in enumerate(befehle, 1):
            _sende(s, json.dumps({"id": i, "type": art}).encode())
        antworten = {}
        while len(antworten) < len(befehle):
            m = _empfange(s)
            if m.get("type") == "result":
                if not m.get("success"):
                    raise OSError(f"Home Assistant: {m.get('error', {}).get('message', 'Fehler')}")
                antworten[m["id"]] = m["result"]
        return [antworten[i] for i in range(1, len(befehle) + 1)]


def _raeume(url, token):
    """Etagen, Räume und Zuordnung der Entitäten; höchstens einmal je Minute neu."""
    if _register["daten"] and _register["schluessel"] == (url, token) and time.time() - _register["stand"] < 60:
        return _register["daten"]
    etagen, raeume, geraete, liste = _ws(url, token, [
        "config/floor_registry/list", "config/area_registry/list",
        "config/device_registry/list", "config/entity_registry/list_for_display"])
    etage = {e["floor_id"]: (e.get("level") if e.get("level") is not None else 99, e["name"]) for e in etagen}
    ordnung = sorted(raeume, key=lambda r: (etage.get(r.get("floor_id"), (100, "")), r["name"].lower()))
    geraet_raum = {g["id"]: g.get("area_id") for g in geraete}
    zuordnung, weg = {}, set()
    for e in liste["entities"]:
        # Ausgeblendete sowie Konfigurations- und Diagnose-Entitäten gehören nicht auf die Kacheln.
        if e.get("hb") or e.get("ec") is not None:
            weg.add(e["ei"])
        zuordnung[e["ei"]] = e.get("ai") or geraet_raum.get(e.get("di"))
    daten = ([{"id": r["area_id"], "name": r["name"], "etage": etage.get(r.get("floor_id"), (0, ""))[1]} for r in ordnung],
             zuordnung, weg)
    _register.update(stand=time.time(), schluessel=(url, token), daten=daten)
    return daten


def _rest(url, token, pfad, daten=None):
    anfrage = urllib.request.Request(url.rstrip("/") + pfad, data=json.dumps(daten).encode() if daten is not None else None,
                                     headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"})
    with urllib.request.urlopen(anfrage, timeout=12) as antwort:
        return json.load(antwort)


def stand(url, token):
    raeume, zuordnung, weg = _raeume(url, token)
    geraete = []
    for z in _rest(url, token, "/api/states"):
        eid = z["entity_id"]
        art = eid.split(".")[0]
        if art not in ZEIGEN or eid in weg:
            continue
        a = z.get("attributes", {})
        geraete.append({"id": eid, "art": art, "name": a.get("friendly_name") or eid, "zustand": z["state"],
                        "raum": zuordnung.get(eid), "m": {k: a[k] for k in MERKMALE if a.get(k) is not None}})
    return {"raeume": raeume, "geraete": geraete}


def schalte(url, token, entity_id, dienst, daten=None):
    art = str(entity_id).split(".")[0]
    if dienst not in DIENSTE.get(art, ()):
        raise ValueError("Diese Aktion ist nicht erlaubt")
    erlaubt = {"brightness_pct", "percentage", "position", "temperature", "hvac_mode", "volume_level", "value", "option"}
    inhalt = {k: v for k, v in (daten or {}).items() if k in erlaubt}
    _rest(url, token, f"/api/services/{art}/{dienst}", {**inhalt, "entity_id": entity_id})
    return {"ok": True}
