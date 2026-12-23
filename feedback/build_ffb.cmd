@echo off
setlocal
cd /d "%~dp0.."
if not exist build mkdir build
where cl.exe >nul 2>&1
if errorlevel 1 (
 for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do call "%%i\VC\Auxiliary\Build\vcvars64.bat"
)
cl.exe /nologo /O2 /EHsc /std:c++17 /W4 /utf-8 feedback\ffb.cpp /Fobuild\ffb.obj /Febuild\roadlab_ffb.exe /link dinput8.lib dxguid.lib user32.lib
exit /b %errorlevel%
