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

## Schritt 1: Nutzer befragen (gesammelt, in einem Block)
1. 3D-Drucker: wie viele, welche, läuft Klipper/Moonraker, Adressen?
2. Spoolman, Part-DB, Grocy, Home Assistant: was gibt es, welche Adressen?
3. Slicer (OrcaSlicer?) und wo liegen STL-/3MF-/G-Code-Dateien?
4. Etikettendrucker (hier: Niimbot D101), RFID-Leser, ESPHome: vorhanden?
5. Was davon soll weg?

Fasse dann in wenigen Zeilen zusammen, was du anpasst, und warte auf das Ja.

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
- `haus.py` + `web/js/haus.js`: Reiter Home Assistant, Steuerung. Räume und Geräte kommen automatisch aus seinem Home Assistant.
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
