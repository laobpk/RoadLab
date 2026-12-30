@echo off
setlocal
chcp 65001 >nul
python -u -B -X utf8 "%~dp0merge_watch.py" --follow --open
if errorlevel 1 pause
