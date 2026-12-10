@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs owner-unlock
if errorlevel 1 echo Owner unlock failed.
pause
