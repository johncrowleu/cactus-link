@echo off
setlocal
cd /d "%~dp0"
if not exist "private-data\backup-config.json" (
 echo Configure private-data\backup-config.json and run 14_BACKUP_ENCRYPTED.bat first.
 pause
 exit /b 1
)
rem Use the current Windows user only. Existing task is not silently replaced.
schtasks /create /tn "CACTUS LINK Encrypted Backup" /tr "\"%~dp0tools\backup-daily.bat\"" /sc DAILY /st 03:00 /it
if errorlevel 1 (
 echo Schedule not created. Check Task Scheduler and existing task.
 pause
 exit /b 1
)
echo Daily at 03:00 Windows local time, while the current user is signed in.
pause
