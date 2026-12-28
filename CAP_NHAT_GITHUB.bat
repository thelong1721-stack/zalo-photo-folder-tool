@echo off
chcp 65001 >nul
title Cap Nhat Phien Ban Moi Tu GitHub - Zalo Tu Dong Tai Anh

set "INSTALL_DIR=%LOCALAPPDATA%\ZaloAutoPhotoTool"
if not exist "%INSTALL_DIR%\update_from_github.ps1" (
    set "INSTALL_DIR=%~dp0"
)

echo ========================================================================
echo   KIEM TRA & CAP NHAT PHIEN BAN MOI TU GITHUB (Dev: The Long)
echo ========================================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -File "%INSTALL_DIR%\update_from_github.ps1" -InstallDir "%INSTALL_DIR%"
set "RC=%ERRORLEVEL%"

echo.
if "%RC%"=="10" (
    echo ========================================================================
    echo   DA CAP NHAT XONG! Vui long dong Zalo cu va mo lai icon ngoai Desktop
    echo   (hoac bam tai lai tren chrome://extensions va nhan F5 tren Zalo).
    echo ========================================================================
)
pause
