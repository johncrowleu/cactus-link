@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs backup-files
if errorlevel 1 (
 echo Backup incomplete. No database or cloud storage data was changed.
 pause
 exit /b 1
)
pause
