@echo off
setlocal
cd /d "%~dp0"
if not exist build\world.dll call build.cmd
python -B to_recorder.py %*
pause
