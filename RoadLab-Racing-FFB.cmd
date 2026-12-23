@echo off
setlocal
cd /d "%~dp0"
python -c "import urllib.request; assert b'roadlab-ffb' in urllib.request.urlopen('http://127.0.0.1:18809/',timeout=1).read()" >nul 2>&1
if not errorlevel 1 (
 start "" "http://127.0.0.1:18809/"
 exit /b 0
)
call feedback\build_ffb.cmd
if errorlevel 1 goto failed
python -X utf8 -B race_server.py --port 18809 --enable-ffb
if not errorlevel 1 exit /b 0
:failed
pause
