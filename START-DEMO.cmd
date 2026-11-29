@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
 echo Install Node.js 24 LTS from https://nodejs.org and run npm ci in this folder.
 pause
 exit /b 1
)
node server.mjs
pause
