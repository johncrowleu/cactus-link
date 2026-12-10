@echo off
setlocal
cd /d "%~dp0"
node tools/check-project.mjs
if errorlevel 1 (
 echo Check failed. See errors above.
 pause
 exit /b 1
)
pause
