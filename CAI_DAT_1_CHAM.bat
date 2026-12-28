@echo off
chcp 65001 >nul
title Cai Dat 1 Cham - Zalo Tu Dong Tai Anh & Video (Zalo Web + App Zalo PC)

set "SRC_DIR=%~dp0"
set "INSTALL_DIR=%LOCALAPPDATA%\ZaloAutoPhotoTool"

echo ========================================================================
echo   DANG CAI DAT 1 CHAM: ZALO TU DONG TAI ANH & VIDEO XEP THU MUC
echo   Ho tro ca 2: Zalo Web (Tu dong 100%%) + App Zalo PC tren may tinh
echo ========================================================================
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$src = '%SRC_DIR%'.TrimEnd('\'); " ^
  "$dst = '%INSTALL_DIR%'; " ^
  "if (-not (Test-Path (Join-Path $src 'extension\manifest.json'))) { Write-Host 'LOI: Khong tim thay thu muc extension!' -ForegroundColor Red; exit 1 }; " ^
  "New-Item -ItemType Directory -Path $dst -Force | Out-Null; " ^
  "if (Test-Path (Join-Path $dst 'extension')) { Remove-Item -Recurse -Force (Join-Path $dst 'extension') }; " ^
  "Copy-Item -Path (Join-Path $src 'extension') -Destination (Join-Path $dst 'extension') -Recurse -Force; " ^
  "foreach ($f in @('version.json','launch_zalo_tool.ps1','Mo_Zalo_Auto_Tai_Anh.vbs','zalo_pc_helper.ps1','Mo_Ho_Tro_Zalo_PC.vbs','update_from_github.ps1','CAP_NHAT_GITHUB.bat','zalo_tool.ico','GO_CAI_DAT.bat','HUONG_DAN_SU_DUNG.txt')) { " ^
  "  $fp = Join-Path $src $f; if (Test-Path $fp) { Copy-Item -Path $fp -Destination (Join-Path $dst $f) -Force } " ^
  "}; " ^
  "$desktop = [Environment]::GetFolderPath('Desktop'); " ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$sc1 = $ws.CreateShortcut((Join-Path $desktop 'Zalo Web - Tu Dong Tai Anh.lnk')); " ^
  "$sc1.TargetPath = 'wscript.exe'; " ^
  "$sc1.Arguments = '\"' + (Join-Path $dst 'Mo_Zalo_Auto_Tai_Anh.vbs') + '\"'; " ^
  "$sc1.WorkingDirectory = $dst; " ^
  "$sc1.IconLocation = (Join-Path $dst 'zalo_tool.ico') + ',0'; " ^
  "$sc1.Description = 'Mo Zalo Web tich hop san Tool Tu Dong Tai Anh HD & Video MP4 Xep Thu Muc'; " ^
  "$sc1.Save(); " ^
  "$sc2 = $ws.CreateShortcut((Join-Path $desktop 'Zalo PC - Ho Tro Xep Thu Muc.lnk')); " ^
  "$sc2.TargetPath = 'wscript.exe'; " ^
  "$sc2.Arguments = '\"' + (Join-Path $dst 'Mo_Ho_Tro_Zalo_PC.vbs') + '\"'; " ^
  "$sc2.WorkingDirectory = $dst; " ^
  "$sc2.IconLocation = (Join-Path $dst 'zalo_tool.ico') + ',0'; " ^
  "$sc2.Description = 'Thanh cong cu ho tro App Zalo PC (Zalo.exe) tu tao thu muc & xep anh/video'; " ^
  "$sc2.Save(); " ^
  "Write-Host '[OK] Da cai dat xong vao:' $dst -ForegroundColor Green; " ^
  "Write-Host '[OK] Da tao 2 bieu tuong ngoai Desktop:' -ForegroundColor Green; " ^
  "Write-Host '     1) Zalo Web - Tu Dong Tai Anh (tu dong quet & tai 100%%)' -ForegroundColor Cyan; " ^
  "Write-Host '     2) Zalo PC - Ho Tro Xep Thu Muc (dung cung App Zalo PC)' -ForegroundColor Cyan;"

if errorlevel 1 (
    echo.
    echo [LOI] Qua trinh cai dat gap su co. Vui long giai nen het file ZIP truoc khi chay!
    pause
    exit /b 1
)

echo.
echo [OK] Dang mo Zalo tich hop san Tool...
wscript.exe "%INSTALL_DIR%\Mo_Zalo_Auto_Tai_Anh.vbs"

echo.
echo ========================================================================
echo   CAI DAT HOAN TAT 100%%!
echo   Ngoai Desktop da co san 2 bieu tuong cho anh/khach chon dung:
echo   1. Zalo Web - Tu Dong Tai Anh     (Tu dong quet & tai hang loat 100%%)
echo   2. Zalo PC - Ho Tro Xep Thu Muc   (Dung truc tiep voi App Zalo PC)
echo ========================================================================
timeout /t 5 >nul
exit /b 0
