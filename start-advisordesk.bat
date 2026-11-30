@echo off
REM Starts AdvisorDesk and opens it: MySQL (if it is off), the Laravel API, the scheduler and the app.
REM They run in the background without windows. To stop them, run stop-advisordesk.bat.
REM AdvisorDesk also starts by itself when you sign in to Windows (see scripts\advisordesk.ps1 for auto-start on/off).
title AdvisorDesk
cd /d "%~dp0"
echo Starting AdvisorDesk...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\advisordesk.ps1" -Action start
if errorlevel 1 (
  echo.
  echo AdvisorDesk could not start. See the message above.
  pause
)
