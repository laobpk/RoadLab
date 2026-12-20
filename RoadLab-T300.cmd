@echo off
setlocal
cd /d "%~dp0"
rem Open the standard game controllers list. The user opens T300 Properties.
start "" "%SystemRoot%\System32\control.exe" joy.cpl
set "ROADLAB_CHAMPION=1"
call RoadLab.cmd
