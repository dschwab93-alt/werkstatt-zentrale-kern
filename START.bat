@echo off
cd /d "%~dp0"
where claude >nul 2>nul
if errorlevel 1 (
  echo Der Befehl "claude" wurde nicht gefunden.
  echo Nimm die Claude-App: Reiter "Code", diesen Ordner oeffnen, den Text aus PROMPT.md einfuegen.
  start "" notepad PROMPT.md
  pause
  exit /b
)
claude "Richte mir die Werkstatt-Zentrale ein. Lies CLAUDE.md und halte dich daran. Ich bin kein Programmierer: ein Schritt auf einmal, einfache Worte. Fang mit der ersten Frage an."
