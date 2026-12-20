@echo off
setlocal
cd /d "%~dp0"
if not exist build\world.dll call build.cmd
if not exist build\md\Scripts\python.exe python -m venv build\md
build\md\Scripts\python.exe -c "from metadrive import MetaDriveEnv" >nul 2>&1
if errorlevel 1 (
 build\md\Scripts\python.exe -m pip install metadrive-simulator==0.4.3 numpy==2.2.6
 if errorlevel 1 goto done
)
build\md\Scripts\python.exe metadrive_run.py
:done
pause
