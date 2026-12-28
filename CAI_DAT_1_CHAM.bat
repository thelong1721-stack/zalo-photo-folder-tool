@echo off
chcp 65001 >nul
set "SRC_DIR=%~dp0"
if "%SRC_DIR:~-1%"=="\" set "SRC_DIR=%SRC_DIR:~0,-1%"
powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%SRC_DIR%\installer_gui.ps1" -SrcDir "%SRC_DIR%"
exit /b 0
