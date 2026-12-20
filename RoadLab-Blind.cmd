@echo off
setlocal
cd /d "%~dp0"
set "ROADLAB_BLIND=1"
call RoadLab.cmd
