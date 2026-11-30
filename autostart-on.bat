@echo off
REM Makes AdvisorDesk start by itself (in the background, no windows) when you sign in to Windows.
REM Adds a shortcut named "AdvisorDesk" to your Windows Startup folder. Undo with autostart-off.bat.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\advisordesk.ps1" -Action install-autostart
pause
