@echo off
setlocal
cd /d "%~dp0"
call npm test || goto fail
call npm run build:check || goto fail
echo Tests and dry build passed.
pause
exit /b 0
:fail
echo Checks failed. See the output above.
pause
exit /b 1
