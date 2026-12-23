@echo off
cd /d "%~dp0"
echo Starting local server at http://localhost:8080
echo Press Ctrl+C to stop.
echo.
where node >nul 2>&1
if errorlevel 1 (
  echo [X] Node.js was not found in PATH.
  pause
  exit /b 1
)
node serve.js
if errorlevel 1 (
  echo.
  echo [X] Server failed to start. Port 8080 may already be in use.
  pause
  exit /b 1
)
pause
exit /b 0
