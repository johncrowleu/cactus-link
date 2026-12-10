@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs b2-setup
if errorlevel 1 goto fail
echo Backblaze settings saved. Start 04_PUBLISH_TEST.bat next.
pause
exit /b 0
:fail
echo Setup stopped. Check the error above and run this BAT again.
pause
exit /b 1
