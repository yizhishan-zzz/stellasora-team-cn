@echo off
setlocal
cd /d "%~dp0.."
set "NOPAUSE=%~1"
if defined SS_NOPAUSE set "NOPAUSE=nopause"
echo ==================================================
echo   ONE STEP: update resources, build React, push with git
echo   Set SS_SKIP_DATA=1 to skip downloading game resources.
echo   Set SS_DRY_RUN=1 to build and check only (no commit or push).
echo ==================================================
if defined SS_SKIP_DATA goto publish
call "%~dp0UPDATE-DATA.bat" nopause
if errorlevel 1 goto fail
:publish
call "%~dp0PUSH-TO-LIVE.bat" nopause
if errorlevel 1 goto fail
echo [OK] One-step workflow finished.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 0
:fail
echo [X] One-step workflow stopped. Read the error above.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 1
