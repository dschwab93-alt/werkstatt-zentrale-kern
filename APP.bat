@echo off
cd /d "%~dp0"
py -3.12 -c "" >nul 2>nul
if errorlevel 1 (
  echo Python 3.12 fehlt. Installation: https://www.python.org/downloads/release/python-31210/
  pause
  exit /b
)
if not exist venv\fertig.txt (
  echo Einmalige Einrichtung, das dauert ein paar Minuten...
  py -3.12 -m venv venv
  venv\Scripts\python -m pip install -r anforderungen.txt || (echo Installation fehlgeschlagen. & pause & exit /b)
  echo ok> venv\fertig.txt
)
start "" venv\Scripts\pythonw.exe server.py
