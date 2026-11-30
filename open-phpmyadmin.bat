@echo off
REM Opens phpMyAdmin without Apache (Windows Smart App Control blocks XAMPP's Apache on this PC).
REM Uses XAMPP's own PHP. Only reachable from this computer (127.0.0.1). Keep this window open while you use it.
REM MySQL must be running (start-advisordesk.bat starts it). phpMyAdmin asks for a login:
REM use the "advisordesk" account in C:\xampp\AdvisorDesk-passwords.txt.
title phpMyAdmin - http://localhost:8081
echo Starting phpMyAdmin at http://localhost:8081  (close this window to stop it)
start "" http://localhost:8081
"C:\xampp\php\php.exe" -d display_startup_errors=0 -d log_errors=0 -S 127.0.0.1:8081 -t "C:\xampp\phpMyAdmin"
