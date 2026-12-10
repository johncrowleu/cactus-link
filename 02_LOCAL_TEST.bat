@echo off
setlocal
cd /d "%~dp0"
if not exist node_modules\wrangler\bin\wrangler.js goto fail
node tools/build-browser-assets.mjs || goto fail
node tools/test-environment.mjs local || goto fail
echo Open http://127.0.0.1:8791/ after Wrangler says Ready.
echo Login: private-data\TEST_LOGIN_LOCAL.txt
node node_modules/wrangler/bin/wrangler.js dev --local --config wrangler.local.jsonc --ip 127.0.0.1 --port 8791
set "RC=%ERRORLEVEL%"
pause
exit /b %RC%
:fail
echo Run 01_INSTALL.bat first or inspect the error above.
pause
exit /b 1
