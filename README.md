# Werkstatt-Zentrale – der Kern

**Deine ganze Werkstatt in einem Fenster:** 3D-Drucker, Filament, Bauteile, Vorräte, Druckdateien, Etiketten und Home Assistant, als Programm für Windows.

> **Wichtig vorab:** Das ist **keine fertige Software**. Sie wurde für eine bestimmte Werkstatt gebaut. Du bekommst den Kern und passt ihn mit dem KI-Helfer **Claude Code** an deine Werkstatt an. Programmieren musst du dafür nicht können.

**Das Ganze zum Ausdrucken:** [ANLEITUNG.pdf](ANLEITUNG.pdf)

## Was kann das?

| Reiter | Was er macht | Was du dafür brauchst |
|---|---|---|
| Drucker, G-Codes | Drucker ansehen und steuern, Druckdateien ansehen und starten | Drucker mit Klipper/Moonraker |
| Spoolman, Bestellen | Filamentspulen verwalten, Nachbestell-Knöpfe | Spoolman-Server |
| Part-DB | Elektronik-Bauteile suchen und buchen | Part-DB-Server und API-Token |
| Grocy | Vorräte und Einkaufsliste | Grocy-Server und API-Schlüssel |
| Home Assistant | Die echte Home-Assistant-Oberfläche in der Zentrale (Einstellungen, Updates, alles), Drucker einschalten | Home Assistant und Token |
| STL, 3MF, CAD, Platinen, Code, Projekte | Dateien finden, mit Vorschau sortieren, Projekte planen | Ordner auf deinem PC |
| Netzwerk-Oberflächen | Proxmox, Zigbee2MQTT, Router und andere Weboberflächen als eigene Reiter, direkt in der Zentrale | Adressen in den Einstellungen („Name = Adresse“) |
| Etiketten | Etiketten gestalten und drucken | Niimbot D101 oder Windows-Drucker |
| Jarvis und KI-Funktionen | Fragen stellen, Dateien benennen, Etiketten aus Foto | Anthropic-API-Schlüssel |
| Browser, Generatoren, Kosten | Modelle herunterladen, Box nach Maß, Druckkosten | Kosten erst nach der Anpassung |

Du brauchst **nicht alles**. Was du nicht hast, lässt du von Claude ausblenden.

## Wie funktioniert das?

Auf deinem PC läuft ein kleiner Dienst, das Programmfenster zeigt ihn an. Er fragt deine Geräte und Dienste in deinem Heimnetz ab und ist nur von deinem PC aus erreichbar. Deine Schlüssel liegen in der Datei `config.json` auf deinem PC.

## Was du brauchst

- Windows 11
- [Python 3.12](https://www.python.org/downloads/release/python-31210/) („Windows installer (64-bit)“, kostenlos)
- [Claude Code](https://claude.com/claude-code) (braucht ein bezahltes Claude-Abo oder einen API-Zugang)
- Nur für die KI-Funktionen im Programm: einen Anthropic-API-Schlüssel

## Installation in 6 Schritten

1. **Herunterladen:** oben auf den grünen Knopf **Code** drücken, dann **Download ZIP**. Rechtsklick auf die Datei → **Alle extrahieren**. Nicht aus der ZIP heraus starten.
2. **Python und Claude Code installieren**, bei Claude Code einmal anmelden.
3. **`APP.bat` doppelklicken.** Beim ersten Mal dauert es ein paar Minuten. Dann öffnet sich das Programm. Es ist noch leer, Drucker stehen auf „nicht erreichbar“: Das ist richtig.
4. **Reiter „Einstellungen“:** Adressen und Schlüssel eintragen, dann **Speichern und verbinden**.

   | Feld | Wo du den Wert findest |
   |---|---|
   | Spoolman | Nur die Adresse, kein Schlüssel nötig |
   | Part-DB | Adresse; API-Token in deinen Benutzereinstellungen unter „API-Tokens“ |
   | Grocy | Adresse; Zahnrad → „API-Schlüssel verwalten“ |
   | Home Assistant | Adresse; Profil → Sicherheit → „Langlebige Zugriffstoken“ |
   | Anthropic-Schlüssel | [console.anthropic.com](https://console.anthropic.com) → „API Keys“. Kostet nach Verbrauch, zusätzlich zum Abo. Ohne ihn geht alles außer den KI-Funktionen |

5. **Anpassen:** Programm mit dem **⏻-Knopf** oben rechts beenden, `START.bat` doppelklicken. Claude fragt dich, was du hast (Drucker, Dienste, Ordner), und baut das Programm passend um.
6. **Prüfen:** wieder `APP.bat`. Was nicht passt, sagst du Claude, am besten mit Bildschirmfoto.

## Was du selbst noch machen musst

- Deine Drucker, Adressen und Ordner nennen. Im Paket stehen nur Platzhalter wie „Drucker1“.
- Deine Home-Assistant-Geräte (Steckdosen, Energiezähler) mit Claude zuordnen.
- Passwörter und Schlüssel selbst eintippen, **nie in den Claude-Chat**.
- Alles ausprobieren, bevor du dich darauf verlässt.

## Was nicht dabei ist

Die Reiter 3D-Editor und ESPHome sind ausgeblendet, die Hintergrunddienste abgeschaltet. Die in den Einstellungen erwähnte Handy-App liegt nicht bei. Auf fremden Rechnern und Druckern ist der Kern noch nicht erprobt.

## Rechtliches

- Mach damit, was du willst, auch verkaufen ([LICENSE](LICENSE), MIT No Attribution). Fremdbibliotheken haben eigene Lizenzen ([FREMDLIZENZEN.md](FREMDLIZENZEN.md)).
- Ohne Gewähr und ohne Support. Das Programm kann Drucker heizen und bewegen und Geräte schalten, prüfe selbst, was es tut.
- `config.json` enthält deine Schlüssel. Die Datei nicht weitergeben.
