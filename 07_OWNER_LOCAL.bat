@echo off
setlocal
cd /d "%~dp0"
node tools/test-environment.mjs owner-local || goto fail
pause
exit /b 0
:fail
echo Owner update stopped. Review the error above.
pause
exit /b 1
