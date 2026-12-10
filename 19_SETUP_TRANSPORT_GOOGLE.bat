@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
echo Use a Google Cloud service account JSON key. Never send this key in chat.
echo The key is uploaded only to the verified Cloudflare TEST as a Worker secret.
set /p "KEYFILE=Full path to service account JSON file (without quotes): "
if not defined KEYFILE exit /b 1
node tools/test-environment.mjs transport-google-setup "%KEYFILE%"
if errorlevel 1 (
 echo Setup failed. See RELEASE_26.12.24.md.
 pause
 exit /b 1
)
echo Open Transport - Google Sheets, share the sheet and paste the URL.
pause
