@echo off
title SITELINE server
cd /d "%~dp0"
where node >nul 2>nul || (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org/ and run this again.
  pause
  exit /b 1
)
if not exist node_modules\ws (
  echo First run: installing the server library...
  call npm install --omit=dev --no-audit --no-fund
)
rem Your own settings (for example:  set MAX_ROOMS=50 ) go in a file called my-settings.bat next to this one.
rem It is never replaced by an update, unlike this file.
if exist my-settings.bat call my-settings.bat
rem windows-run.ps1 keeps the game files up to date from GitHub and runs the server (see README.txt).
rem This loop starts it again after an update or if it ever crashes.
for /l %%i in (0,0,1) do (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0windows-run.ps1"
  echo.
  echo The server stopped or has just been updated. Starting again in 5 seconds - close this window to stop it.
  timeout /t 5 /nobreak >nul
)
