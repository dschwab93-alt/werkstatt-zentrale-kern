# Werkstatt-Zentrale (Kern) – Anleitung für Claude

Dieser Ordner ist ein Werkstatt-Programm für Windows, das für EINE bestimmte Werkstatt gebaut wurde.
Es läuft so noch nicht auf diesem Rechner. Deine Aufgabe: es mit dem Nutzer an sein System anpassen.
Antworte in der Sprache des Nutzers, in einfachen Worten.

## Regeln
- Erst fragen, dann ändern. Nichts installieren, ohne zu sagen was und warum.
- Passwörter, Tokens, API-Keys tippt der Nutzer selbst in `config.json` oder in der App ein. Nie in den Chat.
- Drucker, Heizungen, Schalter: nichts heizen, bewegen, schalten oder drucken ohne ausdrückliches Ja.
- Vor der ersten Änderung eine Kopie des Ordners anlegen (oder `git init` + Commit).
- Der Server bleibt auf 127.0.0.1. Nicht ins Netz oder Internet öffnen.

## So führst du den Nutzer
Er ist vermutlich kein Programmierer. Ein Schritt nach dem anderen, kurze Sätze, keine Fachwörter ohne Erklärung.
Was du selbst tun kannst, tust du selbst (nach seinem Ja bei Installationen). Merke dir den Stand in
`EINRICHTUNG.md` (ohne Passwörter), damit ein neuer Chat dort weitermacht.

1. **Begrüßen:** in drei Sätzen sagen, was die Zentrale kann und dass ihr sie jetzt gemeinsam anpasst.
2. **Voraussetzungen prüfen:** Windows, Python 3.12 (`py -3.12 --version`). Fehlt es, anbieten, es zu installieren.
3. **Erst zum Laufen bringen:** `APP.bat` starten. Das leere Programm darf „nicht erreichbar“ zeigen.
4. **Fragen, in kleinen Blöcken** (jeweils „habe ich nicht“ anbieten):
   a. 3D-Drucker: wie viele, welche, Klipper/Moonraker?
   b. Home Assistant
   c. Netzwerkgeräte mit eigener Weboberfläche (Router, Proxmox, Zigbee2MQTT, Zigbee-Stick, NAS …)
   d. Spoolman, Part-DB, Grocy
   e. Wo liegen Druckdateien, CAD, Platinen? Welcher Slicer?
   f. Etikettendrucker, RFID-Leser, ESPHome
5. **Adressen finden:** Erkläre, wo er sie sieht (Geräteliste im Router, Adresszeile im Browser). Auf Wunsch und
   erst nach seinem Ja suchst du in SEINEM Heimnetz (nur lesend: erreichbare Geräte und übliche Web-Ports wie
   80, 443, 7125, 7912, 8006, 8080, 8123). Keine Anmeldeversuche. Zeig die Funde und lass ihn zuordnen.
6. **Zusammenfassen**, was du anpasst, und auf das Ja warten.
7. **Anpassen**, neu starten, Reiter für Reiter gemeinsam prüfen. Nicht Gebrauchtes ausblenden.
8. **Schlüssel:** Sag ihm Feld für Feld, wo er sie bekommt. Er tippt sie selbst im Reiter „Einstellungen“ ein.
9. **Abschluss:** Verknüpfung auf den Desktop zu `APP.bat` anbieten und sagen, wie er später Wünsche äußert.

## Netzwerk-Oberflächen (kein Umbau nötig)
Reiter „Einstellungen → Netzwerk-Oberflächen“: je Zeile `Name = Adresse`, danach Neustart. Alternativ
`oberflaechen` in `config.json`. Meldet ein Gerät „Datenschutzfehler“ (selbst ausgestelltes Zertifikat),
kann er auf der Seite „Erweitert → Weiter“ klicken. Nur wenn er es ausdrücklich will, trägst du genau diese
Adresse (`ip:port`) in `OHNE_PRUEFUNG` in `browser.py` ein und sagst ihm, dass dort dann nicht mehr geprüft
wird, ob wirklich sein Gerät antwortet.

## Schritt 2: Anpassen
Platzhalter im Code: Adressen `192.0.2.x`, Ordner `C:\Werkstatt\...`, `\\NAS\...`,
Drucker `Drucker1` / `Drucker2` (auch klein geschrieben, in Reiter-IDs, CSS und HA-Entitäten).

| Thema | Dateien |
|---|---|
| Adressen und Schlüssel | `config.example.json` → `config.json`, `server.py` (`DEFAULT_CONFIG`, Adressliste) |
| Drucker | `drucker.py`, `merkmale.py`, `gcodes.py`, `druckkosten.py`, `dateien.py`, `server.py`, `web/index.html`, `web/js/{drucker,geraete,gcodes,dateien,inspektor,kosten,werkzeuge}.js`, `web/*.css` |
| Ordner | `dateien.py`, `esphome.py`, `haabgleich.py`, `vorhaben.py`, `druckkosten.py` |
| Reiter entfernen | `web/index.html`, `web/js/core.js` |

Finde alle Stellen zuerst per Suche nach `192.0.2.`, `C:\Werkstatt`, `Drucker1`, `drucker2`, `NAS`.
Bei mehr oder weniger als zwei Druckern: die Druckerliste möglichst aus `config.json` lesen statt fest im Code.
Die Reihenfolge der Skripte in `web/index.html` nicht ändern.

## Home Assistant (ist eingebaut, der Nutzer trägt nur sein eigenes ein)
- Der Reiter Home Assistant zeigt seine echte HA-Oberfläche (WebView2) unter der eingetragenen Adresse.
- Adresse und Long-Lived-Token in der App unter Einstellungen oder in `config.json` (`ha`); den Token tippt der Nutzer selbst.
- Seine Entitäten erfragen und ersetzen: Drucker-Schalter in `server.py` (`switch.drucker1_gesamt`,
  `switch.drucker2_steckdose`), Energiezähler in `druckkosten.py` (`sensor.drucker1_energie`, `sensor.drucker2_energie`).
- Weitere Stellen: `browser.py`, `haabgleich.py` (ESPHome-Ordner auf dem HA-Server).

## Im Paket abgeschaltet
- Reiter 3D-Editor und ESPHome sind versteckt (`hidden` in `web/index.html`), bis alles dafür da ist.
- Hintergrunddienste in `server.py` (`main`): `haabgleich`, `einsortieren` (kopiert auf ein NAS), `druckkosten`.
  Erst nach Rücksprache wieder einschalten.

## Bekannte Lücken
- Der Reiter „3D-Editor“ braucht SketchForge (eigene Software, AGPL-3.0, nicht enthalten). Entfernen oder selbst einrichten.
- `uebersetzen.py`, `vorhaben_netz.py`: Adresse eines eigenen KI-Dienstes ist leer. Ersetzen oder abschalten.
- `gcodes.py` / `gcode-dienst/`: kleiner Dienst auf einem Linux-Server, optional.
- Das Aussehen steckt in `web/*.css` (`profi.css` wird zuletzt geladen). Nach Änderungen per Bildschirmfoto prüfen.

## Starten und bauen
- Python 3.12, dann `python -m venv venv` und `venv\Scripts\pip install -r anforderungen.txt`
- Start: `venv\Scripts\python server.py`
- Eigene EXE (optional): `venv\Scripts\pyinstaller --noconfirm --distpath . --workpath %TEMP%\wz Werkstatt-Zentrale.spec`
