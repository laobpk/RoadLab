@echo off
setlocal
cd /d "%~dp0"
set "ROADLAB_MERGE=1"
call RoadLab.cmd
