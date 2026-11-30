@echo off
REM Stops AdvisorDesk's API, scheduler and app. MySQL keeps running (stop it in the XAMPP Control Panel if you want).
title AdvisorDesk - stop
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\advisordesk.ps1" -Action stop
timeout /t 4 >nul
