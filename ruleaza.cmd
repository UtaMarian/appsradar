@echo off
rem Ruleaza radarul o data si deschide raportul (daca emailul nu e configurat).
cd /d "%~dp0"
node src\radar.mjs --open %*
