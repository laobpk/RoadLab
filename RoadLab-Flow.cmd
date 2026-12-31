@echo off
setlocal
chcp 65001 >nul
python -u -B -X utf8 "%~dp0flow_report.py" --open
if errorlevel 1 pause
