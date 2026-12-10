@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs backup-workspace
if errorlevel 1 (
 echo Backup failed. No database data was changed.
 pause
 exit /b 1
)
pause
