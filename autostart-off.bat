@echo off
REM Stops AdvisorDesk from starting by itself when you sign in to Windows (removes the Startup shortcut).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\advisordesk.ps1" -Action remove-autostart
pause
