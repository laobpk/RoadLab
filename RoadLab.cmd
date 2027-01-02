@echo off
setlocal
cd /d "%~dp0"
set "entry=loop"
set "modelFlag="
if defined ROADLAB_CHAMPION (
 set "entry=champion"
 set "modelFlag=--champion"
)
if defined ROADLAB_BLIND (
 set "entry=blind"
 set "modelFlag=--blind"
)
if defined ROADLAB_MERGE (
 set "entry=merge"
 set "modelFlag=--merge"
)
if defined ROADLAB_PACE (
 set "entry=pace"
 set "modelFlag=--pace"
)
if defined ROADLAB_AHEAD (
 set "entry=ahead"
 set "modelFlag=--ahead"
)
for %%P in (18799 18800) do (
 python -c "import urllib.request; assert b'createAudio' in urllib.request.urlopen('http://127.0.0.1:%%P/drive_audio.js',timeout=1).read()" >nul 2>&1
 if not errorlevel 1 (
  start "" "http://127.0.0.1:%%P/drive.html#%entry%"
  exit /b 0
 )
)
if not exist build\world.dll call build.cmd
if not exist build\world.dll goto failed
python -X utf8 -B server.py --drive %modelFlag%
if not errorlevel 1 exit /b 0
:failed
pause

