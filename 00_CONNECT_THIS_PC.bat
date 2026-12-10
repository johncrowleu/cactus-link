@echo off
setlocal
cd /d "%~dp0"
echo CACTUS LINK 26.11.71 - connect this computer to the existing Cloudflare TEST.
echo Cloudflare only: no Gcore, no new database and no new Worker.
set "STAGE=Node.js 22 and dependencies"
node -v
if errorlevel 1 goto fail
node tools/install-dependencies.mjs
if errorlevel 1 goto fail
set "STAGE=Browser assets"
node tools/build-browser-assets.mjs
if errorlevel 1 goto fail
set "STAGE=Cloudflare login and existing Worker/D1/B2 storage recovery"
echo Sign in through the browser to the account that owns the existing TEST.
echo Existing Backblaze B2, Cloudflare variables and push secrets are preserved when possible.
echo R2 activation and a payment card are not required for an existing B2 backend.
node tools/recover-hybrid.mjs --cloudflare-only
if errorlevel 1 goto fail
set "STAGE=Verified update of the existing Cloudflare TEST"
node tools/test-environment.mjs deploy
if errorlevel 1 goto fail
set "STAGE=Public Cloudflare health"
node tools/cloudflare-health.mjs
if errorlevel 1 goto fail
echo This computer is connected. Next time use 00_UPDATE_AND_RUN.bat here or on another connected PC.
pause
exit /b 0
:fail
echo Connection stopped at: %STAGE%
echo No new working database was intentionally created and no existing database was deleted.
pause
exit /b 1
