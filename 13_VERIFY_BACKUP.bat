@echo off
setlocal
cd /d "%~dp0"
node tools/verify-backup.mjs
if errorlevel 1 (
 echo Verification failed. The cloud database was not modified.
 pause
 exit /b 1
)
pause
