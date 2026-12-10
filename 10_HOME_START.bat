@echo off
setlocal
cd /d "%~dp0"
set "STAGE=Existing dedicated TEST configuration"
if not exist "wrangler.manual.jsonc" (
  echo Existing Cloudflare TEST config not found. Finish 03_CLOUDFLARE_SETUP.bat first.
  goto fail
)
set "STAGE=Node.js 22 and dependencies"
node -v
if errorlevel 1 goto fail
node tools/install-dependencies.mjs
if errorlevel 1 goto fail
set "STAGE=Browser assets"
node tools/build-browser-assets.mjs
if errorlevel 1 goto fail
set "STAGE=Home Worker, shared TEST D1/R2, quick tunnel and Gcore failover"
echo First run asks for a Gcore API key once. It is stored only in private-data.
echo Keep this window open. After READY appears, run 04_PUBLISH_TEST.bat once in another window.
node tools/home-hybrid.mjs
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto fail_code
exit /b 0
:fail_code
echo Exit code: %RC%
:fail
echo Home startup stopped at: %STAGE%
echo No local working database was created and no existing database was deleted.
pause
exit /b 1
