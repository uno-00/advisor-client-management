@echo off
REM Restores an AdvisorDesk backup (database + stored files). It lists the backups, asks which one,
REM and asks you to type RESTORE before changing anything. The current data is backed up first.
REM AdvisorDesk is stopped while restoring and started again afterwards. MySQL must be running.
title AdvisorDesk - restore a backup
cd /d "%~dp0"
echo Restoring replaces ALL current AdvisorDesk data with the backup you choose.
echo Your current data is saved as a backup first, so you can go back.
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\advisordesk.ps1" -Action stop
cd /d "%~dp0backend"
php artisan backup:restore
cd /d "%~dp0"
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\advisordesk.ps1" -Action start -NoBrowser
pause
