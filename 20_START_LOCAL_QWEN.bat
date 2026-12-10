@echo off
cd /d "%~dp0"
start "CACTUS AI" powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -STA -File "%~dp0local-ai\tray.ps1"
exit /b
