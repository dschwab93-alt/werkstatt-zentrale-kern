"""Übersicht der ESPHome-Projekte aus den YAML-Dateien: Name, Zweck, online."""
import re
import socket
from pathlib import Path

# Ein gemeinsamer Stand: die Dateien liegen auf Home Assistant (Samba), PC und Server sehen dieselben Geräte.
ORDNER = Path(r"\\192.0.2.3\config\esphome")
PYTHON = r"C:\Werkstatt\_werkstatt\esphome-venv\Scripts\python.exe"
UMGEBUNG = {"PLATFORMIO_CORE_DIR": r"C:\Werkstatt\_werkstatt\pio", "ESPHOME_DATA_DIR": r"C:\Werkstatt\_werkstatt\esp-data",
            "ESPHOME_ESP_IDF_PREFIX": r"C:\Werkstatt\idf",   # kurzer Pfad, sonst scheitert das Entpacken
            "PYTHONUTF8": "1", "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"}


def _online(host):
    try:
        socket.create_connection((host + ".local", 6053), 1).close()
        return True
    except OSError:
        return False


def projekte(pruefen=True):
    liste = []
    for f in sorted(ORDNER.rglob("*.yaml")):
        if f.name.startswith("secrets") or any("archiv" in t.lower() or t == ".esphome" for t in f.parts):
            continue
        text = f.read_text(encoding="utf-8", errors="replace")
        name = re.search(r"^\s*device_name:\s*(\S+)", text, re.M) or re.search(r"^esphome:\s*\n\s+name:\s*([\w-]+)", text, re.M)
        titel = re.search(r'^\s*friendly(?:_name)?:\s*"?([^"\n$]+)', text, re.M)
        zweck = [z.lstrip("# ") for z in text.splitlines()[:8] if z.startswith("#")][:3]
        host = name.group(1) if name else f.stem
        liste.append({"name": host, "titel": titel.group(1).strip() if titel else host,
                      "zweck": " ".join(zweck), "datei": str(f), "online": False, "id": f.stem,
                      "gesperrt": "garage" in f.stem})
    if pruefen and liste:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(len(liste)) as pool:
            for p, an in zip(liste, pool.map(_online, [p["name"] for p in liste])):
                p["online"] = an
    return liste


# ---------- Live-Protokoll über die native ESPHome-API (braucht den API-Schlüssel des Geräts) ----------
_LOGS = {}


def _mitlesen(name, schluessel, eintrag):
    import asyncio
    import re as _re
    import time
    from aioesphomeapi import APIClient, LogLevel

    async def lauf():
        c = APIClient(socket.gethostbyname(name + ".local"), 6053, "", noise_psk=schluessel)
        await asyncio.wait_for(c.connect(login=True), 10)
        c.subscribe_logs(lambda m: eintrag["zeilen"].append(_re.sub(r"\x1b\[[0-9;]*m", "", m.message.decode(errors="replace"))),
                         log_level=LogLevel.LOG_LEVEL_DEBUG, dump_config=True)
        while time.time() - eintrag["gefragt"] < 15:   # Fenster zu -> Verbindung beenden
            await asyncio.sleep(1)
        await c.disconnect()

    try:
        asyncio.run(lauf())
    except Exception as e:
        eintrag["zeilen"].append(f"Verbindung fehlgeschlagen: {type(e).__name__}: {e}")
        eintrag["fehler"] = time.time()


def protokoll(name, schluessel):
    import threading
    import time
    from collections import deque
    if not schluessel:
        return {"schluessel": False, "zeilen": []}
    e = _LOGS.get(name)
    if not e or (not e["faden"].is_alive() and time.time() - e.get("fehler", 0) > 10):
        e = _LOGS[name] = {"zeilen": deque(maxlen=300), "gefragt": time.time()}
        e["faden"] = threading.Thread(target=_mitlesen, args=(name, schluessel, e), daemon=True)
        e["faden"].start()
    e["gefragt"] = time.time()
    return {"schluessel": True, "zeilen": list(e["zeilen"])}


def schluessel_aus_yaml(name):
    """API-Schlüssel direkt aus der YAML (oder secrets.yaml); bleibt im Programm, wird nie angezeigt."""
    for p in projekte(False):
        if p["name"] != name:
            continue
        m = re.search(r"^api:.*?^\s+key:\s*(!secret\s+)?[\"']?([^\s\"']+)", Path(p["datei"]).read_text(encoding="utf-8"), re.M | re.S)
        if not m:
            return None
        if not m.group(1):
            return m.group(2)
        s = ORDNER / "secrets.yaml"
        g = s.exists() and re.search(rf"^{re.escape(m.group(2))}:\s*[\"']?([^\s\"']+)", s.read_text(encoding="utf-8"), re.M)
        return g.group(1) if g else None


def schluessel_ergaenzen(datei):
    """Steht in der YAML "encryption:" ohne Schlüssel, erzeugt die Zentrale beim Flashen selbst einen."""
    import base64, secrets, shutil
    text = Path(datei).read_text(encoding="utf-8")
    leer = re.search(r"^([ \t]+)encryption:[ \t]*$(?!\n[ \t]+key:)", text, re.M)
    if not leer:
        return False
    shutil.copy(datei, f"{datei}.bak-schluessel")
    zeile = f'\n{leer[1]}  key: "{base64.b64encode(secrets.token_bytes(32)).decode()}"'
    Path(datei).write_text(text[:leer.end()] + zeile + text[leer.end():], encoding="utf-8")
    return True


# ---------- Kompilieren / Flashen lokal (ein Auftrag zur Zeit) ----------
AUFTRAG = {"laeuft": False, "titel": "", "zeilen": [], "ok": None}


def yaml_text(name):
    """Konfiguration eines Geräts zum Ansehen; Schlüssel und Passwörter bleiben verdeckt."""
    p = next((x for x in projekte(False) if x["name"] == name), None)
    if not p:
        raise ValueError("Gerät nicht gefunden")
    text = Path(p["datei"]).read_text(encoding="utf-8", errors="replace")
    return re.sub(r"(?im)^(\s*-?\s*[\w-]*(?:key|password|passwort|token|secret|psk)[\w-]*\s*:[ \t]*)(?!!secret\b|[ \t]*$)[^\n]+",
                  r"\1••••••", text)


def ports():
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DEVICEMAP\SERIALCOMM") as k:
            werte = [winreg.EnumValue(k, i) for i in range(winreg.QueryInfoKey(k)[1])]
            return [w[1] for w in werte if "bth" not in w[0].lower()]   # Bluetooth-Ports sind nie ein ESP
    except OSError:
        return []


def stand():
    return {**AUFTRAG, "zeilen": list(AUFTRAG["zeilen"])[-400:], "ports": ports(),
            "secrets": (ORDNER / "secrets.yaml").exists()}


def ablegen(name):
    """Fertige Firmware aus dem tiefen Bauordner an einen festen Platz kopieren: 05-ESPHome\\Firmware."""
    import shutil
    bau = Path(UMGEBUNG["ESPHOME_DATA_DIR"]) / "build" / name
    ziel = Path(r"C:\Werkstatt\05-ESPHome\Firmware")
    ziel.mkdir(exist_ok=True)
    fertig = []
    for art in ("factory", "ota"):
        quelle = max(bau.rglob(f"firmware.{art}.bin"), key=lambda x: x.stat().st_mtime, default=None)
        if quelle:
            fertig.append(shutil.copy2(quelle, ziel / f"{name}.{art}.bin"))
    return fertig


def zertifikate():
    """CA-Liste für ESPHome-Downloads: certifi plus alles, dem Windows vertraut (z. B. Norton Web Shield)."""
    import ssl
    ziel = Path(r"C:\Werkstatt\_werkstatt\ca-bundle.pem")
    basis = Path(PYTHON).parents[1] / "Lib" / "site-packages" / "certifi" / "cacert.pem"
    pem = [basis.read_text(encoding="ascii", errors="ignore")]
    for speicher in ("ROOT", "CA"):
        pem += [ssl.DER_cert_to_PEM_cert(c) for c, art, _ in ssl.enum_certificates(speicher) if art == "x509_asn"]
    ziel.write_text("".join(pem), encoding="ascii")
    return {k: str(ziel) for k in ("SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "GIT_SSL_CAINFO", "CURL_CA_BUNDLE")}


def starten(gid, aktion, ziel="", bestaetigt=False):
    import os
    import subprocess
    import threading
    import time
    p = next((x for x in projekte(False) if x["id"] == gid), None)
    if not p or aktion not in ("kompilieren", "flashen"):
        raise ValueError("Unbekanntes Gerät oder Aktion")
    if not (ORDNER / "secrets.yaml").exists():
        raise ValueError("secrets.yaml fehlt in " + str(ORDNER))
    schritte = [["compile", p["datei"]]]
    if aktion == "flashen":
        if p["gesperrt"]:
            raise ValueError("Dieses Gerät ist gegen Flashen gesperrt")
        if not bestaetigt:
            raise ValueError("Flashen braucht eine Bestätigung")
        if ziel and ziel not in ports():
            raise ValueError("Unbekannter Anschluss")
        schluessel_ergaenzen(p["datei"])
        schritte.append(["upload", p["datei"], "--device", ziel or p["name"] + ".local"])
    if AUFTRAG["laeuft"]:
        raise ValueError("Es läuft schon ein Auftrag")
    AUFTRAG.update(laeuft=True, ok=None, titel=f"{aktion.capitalize()} {p['titel']}", zeilen=[])

    def lauf():
        start, ok = time.time(), False
        try:
            for s in schritte:
                proz = subprocess.Popen([PYTHON, "-m", "esphome", *s], cwd=ORDNER, env={**{k: v for k, v in os.environ.items() if not k.startswith(("MSYS", "MINGW"))}, **UMGEBUNG, **zertifikate()},
                                        stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                        text=True, encoding="utf-8", errors="replace", creationflags=subprocess.CREATE_NO_WINDOW)
                for zeile in proz.stdout:
                    AUFTRAG["zeilen"].append(re.sub(r"\x1b\[[0-9;]*m", "", zeile.rstrip()))
                    del AUFTRAG["zeilen"][:-2000]
                ok = proz.wait() == 0
                if not ok:
                    break
            if ok:
                for z in ablegen(p["name"]):
                    AUFTRAG["zeilen"].append(f"Firmware liegt hier: {z}")
        except Exception as e:
            AUFTRAG["zeilen"].append(f"{type(e).__name__}: {e}")
        if not ok and aktion == "flashen" and ziel:
            AUFTRAG["zeilen"].append("TIPP: ESP in den Flash-Modus bringen: USB ab, Taste BOOT (B) gedrückt halten, USB anstecken, "
                                     "loslassen. Dann noch einmal Flashen und den (neuen) Anschluss wählen.")
        AUFTRAG["zeilen"].append(f"--- {'Fertig' if ok else 'FEHLGESCHLAGEN'} nach {int(time.time() - start)} s ---")
        AUFTRAG.update(laeuft=False, ok=ok)

    threading.Thread(target=lauf, daemon=True).start()
    return {"ok": True}


BUILDER = "http://127.0.0.1:6052"


def builder():
    """ESPHome Device Builder auf diesem PC (nur lokal erreichbar); startet ihn, falls er noch nicht läuft."""
    import os
    import subprocess
    import time

    def laeuft():
        with socket.socket() as s:
            s.settimeout(0.3)
            return s.connect_ex(("127.0.0.1", 6052)) == 0

    if not laeuft():
        scripts = Path(PYTHON).parent
        env = {**{k: v for k, v in os.environ.items() if not k.startswith(("MSYS", "MINGW"))}, **UMGEBUNG, **zertifikate()}
        env["PATH"] = str(scripts) + os.pathsep + env.get("PATH", "")
        with open(r"C:\Werkstatt\_werkstatt\esphome-builder.log", "ab") as log:
            subprocess.Popen([str(scripts / "esphome-device-builder.exe"), str(ORDNER), "--host", "127.0.0.1", "--port", "6052"],
                             env=env, stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=subprocess.CREATE_NO_WINDOW)
        ende = time.time() + 60
        while not laeuft():
            if time.time() > ende:
                raise ValueError("ESPHome startet nicht, siehe _werkstatt\\esphome-builder.log")
            time.sleep(1)
    return {"ok": True, "url": BUILDER}
