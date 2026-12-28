@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
set "NOPAUSE=%~1"
if defined SS_NOPAUSE set "NOPAUSE=nopause"
echo ==================================================
echo   Stella Sora - download data/assets and rebuild React release
echo ==================================================
echo.
where node >nul 2>&1 || goto noNode
where npm.cmd >nul 2>&1 || goto noNpm
echo --- [1/7] fetch ss-data from StellaDB ---
node tools\fetch-data.js || goto fail
echo --- [2/7] rebuild characters / patterns / potential tables ---
node tools\build-data.js || goto fail
node tools\build-skills.js || goto fail
node tools\build-dict.js || goto fail
node tools\build-emblems.js
if errorlevel 1 echo     [!] emblem table not updated - keeping old table.
node tools\build-dps-data.js
if errorlevel 1 echo     [!] DPS base data not updated - keeping old data.
echo --- [3/7] rebuild research tables ---
node tools\build-note-effects.js || goto fail
node tools\build-dps-scope.js || goto fail
node tools\build-talent-scope.js || goto fail
node tools\build-hit-schedule.js --check || goto fail
node tools\build-pot-extra.js || goto fail
echo --- [4/7] download icons and artwork ---
node tools\download-icons.js || goto fail
node tools\download-hd.js || goto fail
node tools\compress-images.js || goto fail
echo --- [5/7] apply merged enhanced calculations to canonical assets ---
node web\scripts\build-note-effects-local.mjs || goto fail
node web\scripts\normalize-emblems-local.mjs || goto fail
node web\scripts\build-potential-scopes.cjs || goto fail
node web\scripts\rebase-potential-scopes.cjs || goto fail
node web\scripts\build-local-summary.mjs || goto fail
echo --- [6/7] rebuild production React app ---
pushd web || goto fail
if not exist "node_modules\vite\bin\vite.js" ( echo [SETUP] Installing web dependencies ... & call npm.cmd ci --no-audit --no-fund || goto failPop )
call npm.cmd run build || goto failPop
call npm.cmd run release:sync || goto failPop
call npm.cmd run release:check || goto failPop
popd
echo --- [7/7] data checks ---
node tools\check-data.js || goto fail
echo [OK] Resources downloaded, enhanced data rebuilt and production files staged.
echo      No commit, no push, no D1 change was performed. Run PUSH-TO-LIVE.bat to publish.
goto done
:failPop
popd 2>nul
:fail
echo [X] Update stopped. Read the error above; nothing was pushed to GitHub.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 1
:noNode
echo [X] Node.js was not found in PATH.
goto fail
:noNpm
echo [X] npm.cmd was not found in PATH.
goto fail
:done
echo.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 0
