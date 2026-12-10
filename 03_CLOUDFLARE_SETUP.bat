@echo off
setlocal
cd /d "%~dp0"
if exist "wrangler.manual.jsonc" goto existing
echo This sets up a NEW isolated cactus-link-v24-manual-test Worker and D1.
echo Do not put real employee data here. Existing Google and Cloudflare tests remain unchanged.
set /p confirm="Type TEST to continue: "
if /i not "%confirm%"=="TEST" exit /b 1
call npx --no-install wrangler login || goto fail
call npm run build:check || goto fail
node tools/test-environment.mjs setup || goto fail
echo See the workers.dev URL above. Open private-data\TEST_LOGIN_CLOUD.txt.
pause
exit /b 0
:existing
echo Existing config found. Use 04_PUBLISH.bat instead.
pause
exit /b 1
:fail
echo Setup stopped. See the error above. Do not manually change PORT_READY.
pause
exit /b 1
