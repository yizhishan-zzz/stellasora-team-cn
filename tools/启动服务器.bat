@echo off
setlocal EnableExtensions
cd /d "%~dp0..\web" || goto fail
title Stellasora Local React Server - 8080
where node >nul 2>&1 || goto noNode
where npm.cmd >nul 2>&1 || goto noNpm
if not exist "node_modules\vite\bin\vite.js" (
  echo [SETUP] Installing local dependencies in web ...
  call npm.cmd ci --no-audit --no-fund || goto fail
 )
echo ==================================================
echo   React local server: http://127.0.0.1:8080/
echo   Uses original online auth.json; local edits stay in web\data.
echo   Ctrl+C or close this window to stop. No online data is touched.
echo ==================================================
node "node_modules\vite\bin\vite.js" --host 127.0.0.1 --port 8080 --strictPort --open
if errorlevel 1 goto fail
exit /b 0
:noNode
echo [X] Node.js was not found in PATH.
goto fail
:noNpm
echo [X] npm.cmd was not found in PATH.
:fail
echo.
echo [X] Local server failed to start. Port 8080 may be busy.
pause
exit /b 1
