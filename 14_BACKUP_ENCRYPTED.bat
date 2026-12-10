@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs backup-encrypted manual
if errorlevel 1 (
 echo Backup failed. Check private configuration and storage access.
 pause
 exit /b 1
)
pause
