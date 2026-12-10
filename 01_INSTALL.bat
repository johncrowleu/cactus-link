@echo off
setlocal
cd /d "%~dp0"
node tools/install-dependencies.mjs
if errorlevel 1 goto fail
node tools/build-browser-assets.mjs
if errorlevel 1 goto fail
echo Dependencies installed. For existing cloud deployment run 04_PUBLISH.bat.
pause
exit /b 0
:fail
echo Installation stopped. See error above. No cloud data changed.
pause
exit /b 1
