@echo off
setlocal
cd /d "%~dp0.."
node tools/test-environment.mjs backup-encrypted daily
exit /b %errorlevel%
