@echo off
setlocal
chcp 65001 >nul
python -u -B -X utf8 "%~dp0gpu_replay.py" --usb --since 20261229 --open
if errorlevel 1 pause
