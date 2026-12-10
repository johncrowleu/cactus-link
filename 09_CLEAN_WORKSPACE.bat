@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs clean-work
if errorlevel 1 goto fail
echo Done. If CLEANUP OK was shown, sign in again.
pause
exit /b 0
:fail
echo Cleanup stopped. Read the error above. Do not delete the database manually.
pause
exit /b 1
