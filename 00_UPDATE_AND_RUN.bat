@echo off
setlocal
cd /d "%~dp0"
echo CACTUS LINK 26.12.68 - update the existing Cloudflare TEST from a connected computer.
echo No Gcore is used. Do not publish from two computers at the same time.
set "STAGE=Existing Cloudflare-only recovery configuration"
if not exist "wrangler.manual.jsonc" goto connect
if not exist "private-data\cloudflare-only.json" goto connect
set "STAGE=Stop previous local AI manager"
if exist "%LOCALAPPDATA%\CACTUS_LINK_AI_GATEWAY\gateway-token.txt" (
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0local-ai\stop-managed.ps1"
  if errorlevel 1 goto fail
)
set "STAGE=Node.js 22 and dependencies"
node -v
if errorlevel 1 goto fail
node tools/install-dependencies.mjs
if errorlevel 1 goto fail
set "STAGE=Browser assets"
node tools/build-browser-assets.mjs
if errorlevel 1 goto fail
set "STAGE=Verified update with existing B2, Cloudflare variables and secrets preserved"
node tools/test-environment.mjs deploy
if errorlevel 1 goto fail
set "STAGE=Public Cloudflare health"
node tools/cloudflare-health.mjs
if errorlevel 1 goto fail
echo Update finished. Use the existing Cloudflare address printed above.
if exist "%LOCALAPPDATA%\CACTUS_LINK_AI_GATEWAY\gateway-token.txt" (
  echo Starting local AI automatically on this previously connected PC.
  call "%~dp020_START_LOCAL_QWEN.bat"
)
pause
exit /b 0
:connect
echo This computer is not connected yet. Run 00_CONNECT_THIS_PC.bat first.
goto fail
:fail
echo Update stopped at: %STAGE%
echo No new working database was intentionally created and no existing database was deleted.
pause
exit /b 1
