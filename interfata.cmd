@echo off
rem Porneste interfata web a radarului si o deschide in browser.
cd /d "%~dp0"
node src\server.mjs --open
