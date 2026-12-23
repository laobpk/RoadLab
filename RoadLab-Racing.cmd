@echo off
setlocal
cd /d "%~dp0"
python -c "import urllib.request; assert b'RoadLab Racing' in urllib.request.urlopen('http://127.0.0.1:18808/',timeout=1).read()" >nul 2>&1
if not errorlevel 1 (
 start "" "http://127.0.0.1:18808/"
 exit /b 0
)
python -X utf8 -B race_server.py
if errorlevel 1 pause
