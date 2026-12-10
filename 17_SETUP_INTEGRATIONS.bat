@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs integration-setup
if errorlevel 1 (
 echo Setup stopped. No database changes. See INTEGRATIONS_RELEASE_26.11.05.md.
 pause
 exit /b 1
)
echo Encryption setup finished. External exchange is not enabled automatically.
echo See INTEGRATIONS_RELEASE_26.11.05.md for explicit activation.
pause
