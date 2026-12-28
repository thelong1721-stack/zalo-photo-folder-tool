@echo off
chcp 65001 >nul
title Go Cai Dat - Zalo Tu Dong Tai Anh & Video

echo Dang go cai dat Zalo Tu Dong Tai Anh...
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$desktop = [Environment]::GetFolderPath('Desktop'); " ^
  "foreach ($n in @('Zalo - Tu Dong Tai Anh.lnk','Zalo Web - Tu Dong Tai Anh.lnk','Zalo PC - Ho Tro Xep Thu Muc.lnk')) { " ^
  "  $lnk = Join-Path $desktop $n; if (Test-Path $lnk) { Remove-Item -Force $lnk } " ^
  "}; " ^
  "$dst = Join-Path $env:LOCALAPPDATA 'ZaloAutoPhotoTool'; " ^
  "if (Test-Path $dst) { Remove-Item -Recurse -Force $dst -ErrorAction SilentlyContinue }; " ^
  "Write-Host '[OK] Da go cai dat sach se!' -ForegroundColor Green;"

pause
