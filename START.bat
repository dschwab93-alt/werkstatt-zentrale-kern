@echo off
cd /d "%~dp0"
where claude >nul 2>nul
if errorlevel 1 (
  echo Claude Code fehlt. Installation: https://claude.com/claude-code
  echo Danach diese Datei noch einmal starten.
  pause
  exit /b
)
claude "Lies CLAUDE.md und richte die Werkstatt-Zentrale mit mir ein. Beginne mit den Fragen."
