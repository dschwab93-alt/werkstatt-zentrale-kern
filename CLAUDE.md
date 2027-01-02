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
Er soll so wenig wie möglich tippen. Arbeite selbstständig durch und melde dich nur, wenn du eine
Entscheidung oder Angabe von ihm brauchst. **Jede Auswahl stellst du als Klickfrage** (Werkzeug
`AskUserQuestion`, Mehrfachauswahl wo sinnvoll; gibt es das nicht, nummerierte Liste). Kurze, einfache Sätze.
Installationen erst nach seinem Ja. Stand in `EINRICHTUNG.md` merken (ohne Passwörter).

1. **Start:** zwei Sätze Begrüßung, Windows und Python 3.12 (`py -3.12 --version`) prüfen, `APP.bat` starten.
2. **Bausteine wählen** (Klickfragen, Mehrfachauswahl, Tabelle unten): „Was davon hast du und willst du?“
3. **Nicht Gewähltes entfernen** (siehe unten), danach starten und prüfen, dass keine Fehler erscheinen.
4. **Je gewähltem Baustein** die Angaben holen:
   - **Adressen (IP):** per Klickfrage mit Feld für eigene Eingabe, plus die Wahl „Such sie in meinem Netz“.
     Gesucht wird nur nach seinem Ja, nur in seinem Heimnetz, nur erreichbare Geräte und übliche Web-Ports
     (80, 443, 7125, 7912, 8006, 8080, 8123), ohne Anmeldeversuche. Funde als Klickfrage zum Zuordnen.
   - **API-Schlüssel und Passwörter: niemals in Klickfrage oder Chat.** Sag ihm, wo er den Schlüssel bekommt,
     öffne das Programm und lass ihn ihn dort unter „Einstellungen“ selbst eintippen. Danach fragst du nur
     „Erledigt?“ und prüfst, ob die Verbindung steht.
5. **Dazubauen:** Klickfrage „Möchtest du noch etwas hinzufügen?“ mit Vorschlägen (weiteres Gerät als
   Netzwerk-Reiter, weiterer Drucker, eigener Reiter für etwas Neues, Farben ändern, nein danke).
   Umsetzen, prüfen, wieder fragen, bis er „nein“ sagt.
6. **Abschluss:** Desktop-Verknüpfung zu `APP.bat` anbieten. Sag ihm: Später reicht ein Satz wie
   „Entferne Grocy“ oder „Füge meine Wetterstation hinzu“.

## Bausteine (Reiter in `web/index.html`, `data-tab`)
| Baustein | Reiter | Eigene Dateien |
|---|---|---|
| 3D-Drucker (Klipper) | `drucker1`, `drucker2`, `gcodes`, `kosten` | `drucker.py`, `gcodes.py`, `druckkosten.py`, `js/{drucker,gcodes,kosten}.js` |
| Home Assistant | `ha` | `js/surfen.js` (auch Browser) |
| Netzwerk-Oberflächen | aus Einstellungen | `js/netz.js` |
| Spoolman | `spoolman`, `bestellen` | `js/{spoolman,bestellen}.js` |
| Part-DB | `partdb` | `js/{partdb,neu,kiste}.js` |
| Grocy | `grocy` | `js/grocy.js` |
| 3D-Dateien | `dateien`, `dreimf`, `generatoren` | `dateien.py`, `js/{dateien,bibliothek,generatoren}.js` |
| CAD, Platinen, Code | `cad`, `pcb`, `code` | `projekte.py`, `js/projekte.js` |
| Werkstattprojekte | `vorhaben` | `vorhaben*.py`, `js/{vorhaben,teileliste}.js` |
| Etiketten | `etiketten` | `js/{etiketten,labels,printer}.js` |
| KI-Assistent | `frag` | `frag.py`, `js/{frag,jarvis}.js` |
| Browser, Fotos, Geräte-Zentrale | `browser`, `fotos`, `werkzeuge` | `browser.py`, `js/werkzeuge.js` |

## Entfernen
Die Dateien greifen ineinander. Darum in zwei Stufen:
1. **Ausblenden (Standard):** beim Reiter-Knopf `hidden` setzen. Sofort und ohne Risiko.
2. **Ganz entfernen (wenn er das will):** Knopf, `<section>`, Skript in der Ladeliste, Routen in `server.py`
   und Dateien löschen, **nachdem** du per Suche geprüft hast, wer sie sonst noch benutzt. Vorher Kopie oder
   Commit, danach jeden Reiter anklicken und auf Fehler prüfen. Geht etwas kaputt: zurücknehmen.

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
