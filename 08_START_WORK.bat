@echo off
setlocal
cd /d "%~dp0"
echo [1/3] Checking browser assets...
node --trace-uncaught tools/build-browser-assets.mjs > publish-build.log 2>&1
set "RC=%ERRORLEVEL%"
type publish-build.log
if not "%RC%"=="0" goto fail
echo [2/3] Publishing CACTUS LINK 0.1...
node tools/test-environment.mjs deploy
if errorlevel 1 goto fail
echo [3/3] One-time clean start...
node tools/test-environment.mjs start-work
if errorlevel 1 goto fail
echo Finished. Open the existing CACTUS LINK URL.
pause
exit /b 0
:fail
echo Stopped. Check the message above. Do not delete the database manually.
pause
exit /b 1
