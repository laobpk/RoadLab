@echo off
setlocal
chcp 65001 >nul
if "%~1"=="" (
    python -B -X utf8 "%~dp0obd_review.py" --pick --open
) else (
    python -B -X utf8 "%~dp0obd_review.py" --open "%~f1"
)
if errorlevel 1 pause
