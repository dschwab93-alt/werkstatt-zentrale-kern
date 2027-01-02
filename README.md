# Werkstatt-Zentrale – der Kern

**Deine ganze Werkstatt in einem Fenster.** 3D-Drucker, Home Assistant, Netzwerkgeräte, Filament, Bauteile, Druckdateien und Etiketten, als Programm für Windows. Du kannst es umbauen, wie es dir Spaß macht, und Claude macht die Arbeit.

➡️ [Sofort loslegen](#-in-5-schritten-zu-deiner-zentrale) · [Als PDF zum Ausdrucken](ANLEITUNG.pdf)

## 💡 Die Idee dahinter

Ich habe dieses Programm für mich selbst gebaut, für meine Werkstatt, genau so, wie ich es mir vorstelle. Ich wollte nicht zehn Fenster offen haben, sondern **einen Ort, von dem aus ich alles steuere**. An eine Veröffentlichung hatte ich nie gedacht. Dann haben Leute danach gefragt.

Deshalb bekommst du hier **keine fertige Software**, sondern den Kern: die Idee, den Aufbau und alles, was ich schon eingebunden habe. Deine Werkstatt ist anders als meine, also machst du daraus **deine** Zentrale.

## 🤝 Nimm es und mach deins draus

Benutzen, umbauen, Teile rauswerfen, Neues dazubauen, weitergeben: Mach damit, was dir Spaß macht. Ich erhebe **kein Copyright** darauf, du musst mich weder fragen noch nennen.

Dafür gibt es **keine Garantie**, weder auf Funktionen noch auf sonst etwas.

## ✅ Was ich voraussetze

- Du kennst Claude ein bisschen.
- Claude (die App mit dem Bereich „Code“) ist bei dir sauber eingerichtet und angemeldet.
- Windows-PC und etwas Geduld.

## 🧰 Was schon drin ist

| Bereich | Was du damit machst | Was du dafür brauchst |
|---|---|---|
| Home Assistant | Deine echte Home-Assistant-Seite mit Einstellungen und Updates, Drucker einschalten | Home Assistant |
| Netzwerk-Oberflächen | Proxmox, Zigbee2MQTT, Router, NAS und andere Weboberflächen als eigene Reiter | Die Adressen |
| Drucker, G-Codes | Drucker ansehen und steuern, Druckdateien ansehen und starten | Drucker mit Klipper/Moonraker |
| STL, 3MF, CAD, Platinen, Code | Dateien finden, mit Vorschau sortieren | Ordner auf deinem PC |
| Projekte, Generatoren | Werkstattprojekte mit Teileliste, Box nach Maß | nichts weiter |
| Spoolman, Bestellen | Filamentspulen verwalten und nachbestellen | Spoolman |
| Part-DB | Elektronik-Bauteile und Lagerorte | Part-DB |
| Grocy | Vorräte und Einkaufsliste | Grocy |
| Etiketten | Gestalten und drucken | Niimbot D101 oder Windows-Drucker |
| Jarvis und KI-Funktionen | Fragen stellen, Dateien benennen, Etiketten aus Foto | Anthropic-API-Schlüssel |

Nichts davon ist Pflicht. Das ist ein Baukasten: **Was du nicht hast oder nicht willst, entfernt Claude** (kein Spoolman? weg damit). Und **du kannst jederzeit Neues dazubauen lassen**.

## 🚀 In 5 Schritten zu deiner Zentrale

Ehrlich vorweg: Das ist nicht in fünf Minuten erledigt, und manchmal hakt es. Aber du musst **nicht programmieren**. Claude führt dich Schritt für Schritt.

**1. Claude besorgen.** Die [Claude-App für Windows](https://claude.com/download) installieren und anmelden. Für den Bereich „Code“ brauchst du ein bezahltes Abo (z. B. Pro).

**2. Dieses Projekt herunterladen.** Oben auf den grünen Knopf **Code**, dann **Download ZIP**.

**3. Entpacken.** Rechtsklick auf die ZIP-Datei → **Alle extrahieren**. Am besten nach `C:\Werkstatt-Zentrale`.

**4. Ordner in Claude öffnen.** In der Claude-App auf **Code**, dann den entpackten Ordner auswählen.

**5. Diesen Text reinkopieren** (Knopf oben rechts am Kasten) und Enter drücken:

```text
Richte mir die Werkstatt-Zentrale in diesem Ordner ein. Lies zuerst CLAUDE.md und halte dich genau daran.
Ich bin kein Programmierer: Erkläre alles in einfachen Worten, frag mich per Klickfragen,
was ich brauche, entferne den Rest und biete mir an, Neues dazuzubauen. Mach alles selbst, was du selbst machen kannst.
Wenn ich etwas nicht weiß (zum Beispiel eine IP-Adresse), zeig mir, wie ich sie finde, oder biete an,
nach meinem Ja in meinem Heimnetz danach zu suchen. Passwörter und Schlüssel tippe ich selbst ein,
frag sie nie im Chat ab. Fang mit der Begrüßung und der ersten Frage an.
```

Ab jetzt klickst du dich fast nur noch durch. Claude arbeitet selbst und meldet sich, wenn es etwas von dir braucht.

## 🗣️ Was Claude dich fragen wird

Das meiste zum Anklicken:

- Welche 3D-Drucker hast du?
- Hast du Home Assistant, Spoolman, Part-DB oder Grocy?
- Welche Geräte im Netz sollen einen eigenen Reiter bekommen?
- Wo liegen deine Druck- und CAD-Dateien?
- Was soll raus?
- Möchtest du noch etwas hinzufügen?

Adressen gibst du an oder lässt sie suchen. Schlüssel tippst du selbst ins Programm, nicht in den Chat.

Eine Adresse nicht zur Hand? Sag das. Claude zeigt dir, wo sie steht, oder sucht nach deinem Ja in deinem Heimnetz.

## 🔑 Wo du die Schlüssel findest

Du tippst sie selbst im Programm unter **Einstellungen** ein, **nie in den Chat**.

| Für | Wo |
|---|---|
| Home Assistant | Dein Profil → Sicherheit → „Langlebige Zugriffstoken“ |
| Part-DB | Benutzereinstellungen → „API-Tokens“ |
| Grocy | Zahnrad → „API-Schlüssel verwalten“ |
| KI-Funktionen | [console.anthropic.com](https://console.anthropic.com) → „API Keys“. Kostet extra nach Verbrauch. Ohne ihn geht alles andere trotzdem |

Spoolman, Drucker und Netzwerk-Oberflächen brauchen hier keinen Schlüssel.

## ✨ Danach: weiterbauen

Schreib Claude einfach, was du willst, zum Beispiel:

- „Ich habe noch einen dritten Drucker.“
- „Mach mir einen Reiter für meine Wetterstation.“
- „Der Bereich Grocy soll weg.“
- „Die Farben sollen blau statt orange sein.“

## ❓ Wenn etwas nicht geht

Mach ein Bildschirmfoto, gib es Claude und schreib dazu, was du erwartet hast.

## ⚠️ Gut zu wissen

- Das Programm kann Drucker heizen und bewegen und Geräte schalten. Prüfe nach dem Einrichten, was es tut.
- Die Datei `config.json` enthält deine Schlüssel. Nicht weitergeben.
- Auf fremden Rechnern und Druckern ist der Kern noch nicht erprobt.
- Nicht dabei: 3D-Editor, die erwähnte Handy-App. ESPHome ist ausgeblendet.
- Ohne Claude Code geht es auch von Hand: Python 3.12 installieren, `APP.bat` starten, Code selbst anpassen.
- Fremdbibliotheken haben eigene Lizenzen: [FREMDLIZENZEN.md](FREMDLIZENZEN.md).

## 💬 Fragen?

Schreib mich gern an: auf GitHub unter [Issues](https://github.com/dschwab93-alt/werkstatt-zentrale-kern/issues) (kostenloses GitHub-Konto nötig). Ich antworte, wenn ich Zeit habe, versprechen kann ich nichts. Viel Spaß beim Bauen!
