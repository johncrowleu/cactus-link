@echo off
setlocal
cd /d "%~dp0"
set "STAGE=Existing Cloudflare configuration"
if not exist "wrangler.manual.jsonc" (
  echo Existing Cloudflare config not found. Check that this is the original project folder.
  goto fail
)
set "STAGE=Node.js and project dependencies"
node -v
if errorlevel 1 goto fail
node tools/install-dependencies.mjs
if errorlevel 1 goto fail
set "STAGE=Browser assets"
echo [1/4] Checking browser assets...
node --trace-uncaught tools/build-browser-assets.mjs > publish-build.log 2>&1
set "RC=%ERRORLEVEL%"
type publish-build.log
if not "%RC%"=="0" goto fail_code
set "STAGE=Verify existing workspace, dry-run and publish"
node tools/test-environment.mjs deploy
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto fail_code
set "STAGE=Gcore CDN, home primary, Cloudflare backup and public health"
node tools/hybrid-publish.mjs
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto fail_code
echo CACTUS LINK published. If hybrid mode is configured, open its permanent Gcore URL above; otherwise open the existing URL.
pause
exit /b 0
:fail_code
echo Exit code: %RC%
:fail
echo Deployment stopped at: %STAGE%
echo Build log: publish-build.log. Send the error text above.
pause
exit /b 1
