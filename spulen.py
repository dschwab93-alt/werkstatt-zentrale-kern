"""RFID-Leser, Tag-Abgleich (Handy <-> PC) und D101-Druck über Bluetooth für die Werkstatt-Zentrale."""
import asyncio
import base64
import io
import json
import re
import socket
import threading
import time
import urllib.request

LESER = ["rfid-drucker1", "rfid-drucker2"]
UID = re.compile(r"(?<![0-9A-F])(?:[0-9A-F]{14}|[0-9A-F]{8})(?![0-9A-F])")


def leser_status():
    def online(h):
        try:
            socket.create_connection((h + ".local", 6053), 1.5).close()
            return True
        except OSError:
            return False
    return {h: online(h) for h in LESER}


# ---------- Tag-Abgleich ----------
# Die Handy-App (SpoolTag) schreibt ins Zusatzfeld spooltag_tag, die Leser nutzen die Spoolman-Tags.
def _api(base, method, path, data=None):
    req = urllib.request.Request(base.rstrip("/") + "/api/v1" + path, method=method,
                                 data=None if data is None else json.dumps(data).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=10) as r:
        return json.loads(r.read() or b"null")


def abgleich(base):
    neu_tags, neu_felder, fehler = 0, 0, []
    spulen = _api(base, "GET", "/spool?allow_archived=true")
    vergeben = {t["uid"].upper() for s in spulen for t in s.get("tags") or []}
    for s in spulen:
        try:
            roh = (s.get("extra") or {}).get("spooltag_tag")
            text = json.loads(roh) if roh else ""
            feld = UID.findall(text.upper().split("UID", 1)[-1]) if "UID" in text.upper() else []
            tags = [t["uid"].upper() for t in s.get("tags") or []]
            for u in feld:
                if u not in vergeben:
                    _api(base, "POST", f"/spool/{s['id']}/tag", {"uid": u, "format": "ntag"})
                    vergeben.add(u)
                    tags.append(u)
                    neu_tags += 1
            if any(u not in feld for u in tags):
                alle = list(dict.fromkeys(feld + tags))
                wert = f"{time.strftime('%d.%m.%Y')} · {min(len(alle), 2)}/2 Tags · UID {', '.join(alle)}"
                _api(base, "PATCH", f"/spool/{s['id']}", {"extra": {"spooltag_tag": json.dumps(wert, ensure_ascii=False)}})
                neu_felder += 1
        except Exception as e:  # eine kaputte Spule darf den Rest nicht aufhalten
            fehler.append(f"#{s['id']}: {e}")
    return {"tags": neu_tags, "felder": neu_felder, "fehler": fehler}


# ---------- D101 (Niimbot, Druckablauf "B1") ----------
CHAR = "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f"


def paket(cmd, daten=b"\x01"):
    pruef = cmd ^ len(daten)
    for b in daten:
        pruef ^= b
    return b"\x55\x55" + bytes([cmd, len(daten)]) + daten + bytes([pruef, 0xAA, 0xAA])


def bildzeilen(img):
    """PIL-Bild (Etikett quer, wie in der Oberfläche) -> Druckzeilen als Pakete."""
    from PIL import Image
    img = img.convert("L").transpose(Image.Transpose.ROTATE_270)
    breite = (img.width + 7) // 8 * 8
    px, zeilen = img.load(), []
    for y in range(img.height):
        d = bytearray(breite // 8)
        for x in range(img.width):
            if px[x, y] < 128:
                d[x // 8] |= 0x80 >> (x % 8)
        zeilen.append(bytes(d))
    pakete, y = [], 0
    while y < len(zeilen):
        n = 1
        while y + n < len(zeilen) and n < 255 and zeilen[y + n] == zeilen[y]:
            n += 1
        d = zeilen[y]
        if not any(d):
            pakete.append(paket(0x84, y.to_bytes(2, "big") + bytes([n])))
        else:  # 3 Zähler: schwarze Punkte je Drittel des 192-Punkt-Kopfes (8 Byte)
            z = bytes(min(255, sum(bin(b).count("1") for b in d[i:i + 8])) for i in (0, 8, 16))
            pakete.append(paket(0x85, y.to_bytes(2, "big") + z + bytes([n]) + d))
        y += n
    return pakete, len(zeilen), breite


BLE = threading.Lock()   # immer nur eine Verbindung zum Drucker


def rolle_lesen(d):
    """Antwort auf RfidInfo (0x1A) zerlegen: Rollennummer und Zähler, die Größe steht nicht im Chip."""
    if len(d) < 10:
        return {"rolle": None}
    i = 8
    texte = []
    for _ in range(2):
        n = d[i]
        texte.append(d[i + 1:i + 1 + n].decode("ascii", "replace"))
        i += 1 + n
    alle, benutzt = int.from_bytes(d[i:i + 2], "big"), int.from_bytes(d[i + 2:i + 4], "big")
    return {"rolle": texte[0], "uebrig": alle - benutzt if alle else None}


def rolle():
    with BLE:
        return asyncio.run(_drucken([], 2))


async def _drucken(auftraege, dichte):
    from bleak import BleakClient, BleakScanner
    dev = await BleakScanner.find_device_by_filter(lambda d, a: (d.name or "").startswith("D101"), timeout=10)
    if not dev:
        raise RuntimeError("D101 nicht gefunden – einschalten, Handy-App vom Drucker trennen.")
    antworten = asyncio.Queue()
    puffer = bytearray()

    def empfang(_, data):
        puffer.extend(data)
        while len(puffer) >= 7:
            start = puffer.find(b"\x55\x55")
            if start < 0:
                puffer.clear()
                return
            del puffer[:start]
            if len(puffer) < 4 or len(puffer) < puffer[3] + 7:
                return
            n = puffer[3]
            antworten.put_nowait((puffer[2], bytes(puffer[4:4 + n])))
            del puffer[:n + 7]

    async with BleakClient(dev) as c:
        await c.start_notify(CHAR, empfang)

        async def send(b):
            await c.write_gatt_char(CHAR, b, response=False)
            await asyncio.sleep(0.02)

        async def frage(cmd, erwartet, daten=b"\x01"):
            await send(paket(cmd, daten))
            while True:
                code, d = await asyncio.wait_for(antworten.get(), 10)
                if code == erwartet:
                    return d
                if code == 0xDB:
                    raise RuntimeError(f"Drucker meldet Fehler {d.hex()} (Papier/Deckel prüfen).")

        await send(b"\x03" + paket(0xC1))
        await asyncio.sleep(0.3)
        if not auftraege:   # nur die eingelegte Rolle abfragen
            return rolle_lesen(await frage(0x1A, 0x1B))
        gesamt = sum(a["qty"] for a in auftraege)
        await frage(0x21, 0x31, bytes([dichte]))
        await frage(0x23, 0x33)
        await frage(0x01, 0x02, gesamt.to_bytes(2, "big") + bytes(5))
        fertig = 0
        try:
            for a in auftraege:
                pakete, hoehe, breite = bildzeilen(a["bild"])
                await frage(0x03, 0x04)
                await frage(0x13, 0x14, hoehe.to_bytes(2, "big") + breite.to_bytes(2, "big") + a["qty"].to_bytes(2, "big"))
                for p in pakete:
                    await send(p)
                await frage(0xE3, 0xE4)
                fertig += a["qty"]
            for _ in range(150 + 30 * gesamt):
                d = await frage(0xA3, 0xB3)
                if int.from_bytes(d[:2], "big") >= gesamt and d[2] == 100 and d[3] == 100:
                    break
                await asyncio.sleep(0.2)
        finally:
            try:
                await frage(0xF3, 0xF4)
            except Exception:
                pass  # sonst verdeckt das Aufräumen den eigentlichen Fehler
        return fertig


def drucken(jobs, dichte=2):
    from PIL import Image
    auftraege = [{"qty": max(1, int(j.get("qty", 1))),
                  "bild": Image.open(io.BytesIO(base64.b64decode(j["png"].split(",", 1)[1])))} for j in jobs]
    if any(a["bild"].height > 192 for a in auftraege):
        raise RuntimeError("Etikett ist breiter als der Druckkopf (24 mm).")
    with BLE:
        return {"gedruckt": asyncio.run(_drucken(auftraege, max(1, min(3, int(dichte)))))}
