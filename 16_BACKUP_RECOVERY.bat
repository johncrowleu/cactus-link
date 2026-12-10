@echo off
setlocal
cd /d "%~dp0"
if "%~1"=="" (
 node tools/backup-operator.mjs list
 echo Usage: 16_BACKUP_RECOVERY.bat verify ID
 echo        16_BACKUP_RECOVERY.bat recover ID NEW_PRIVATE_DIRECTORY
 echo        16_BACKUP_RECOVERY.bat fetch ID
 pause
 exit /b 0
)
node tools/backup-operator.mjs %*
exit /b %errorlevel%
