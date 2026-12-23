@echo off
setlocal
cd /d "%~dp0"
set "NOPAUSE=%~1"
if defined SS_NOPAUSE set "NOPAUSE=nopause"
set "T0=%TIME%"
echo ==================================================
echo   Stella Sora - update game data and assets
echo ==================================================
echo.
echo   [1/8] fetch ss-data ........ characters / discs / potentials
echo   [2/8] rebuild JSON ........ auto-add new characters / discs
echo   [3/8] extract skills ...... skills / base stats / potential levels
echo   [4/8] build translation ... EN to CN dictionary
echo   [5/8] download icons ....... potential / disc / char skill / buff
echo   [6/8] download images ...... portraits / outfits
echo   [7/8] compress images ...... skip already processed
echo   [8/8] check data + prerender
echo.
echo ==================================================
echo.
echo --- [1/8] fetch ss-data ---
node --use-system-ca fetch-data.js
if errorlevel 1 node fetch-data.js
if not exist "ss-data\character.json" (
  echo.
  echo     [X] ss-data is missing - the download failed. Check your network and run this again.
  goto fail
)
echo.
echo --- [2/8] rebuild JSON ---
node build-data.js
if errorlevel 1 goto fail
echo.
echo --- [3/8] extract skills and stats ---
node build-skills.js
if errorlevel 1 goto fail
echo.
echo --- [4/8] build translation dictionary ---
node build-dict.js
echo.
echo --- [4.5/8] build emblem attribute table  ^(from ss-data, optional^)
node --use-system-ca build-emblems.js
if errorlevel 1 node build-emblems.js
if errorlevel 1 echo     [!] emblem table not updated - keeping the old one. Not fatal.
echo.
echo --- [4.6/8] build DPS calculator data ^(optional^) ---
node build-dps-data.js
if errorlevel 1 echo     [!] DPS data not updated - keeping the old one. Not fatal.
echo.
echo --- [4.7/8] rebuild DPS scopes / hit schedule / extra damage / report ---
node build-note-effects.js
if errorlevel 1 goto fail
node build-dps-scope.js
if errorlevel 1 goto fail
node build-talent-scope.js
if errorlevel 1 goto fail
node build-hit-schedule.js --check
if errorlevel 1 goto fail
node build-pot-extra.js
if errorlevel 1 goto fail
node build-dps-report.js
if errorlevel 1 goto fail
echo.
echo --- [5/8] download icons ---
node --use-system-ca download-icons.js
if errorlevel 1 node download-icons.js
if errorlevel 1 goto fail
echo.
echo --- [6/8] download images ---
node --use-system-ca download-hd.js
if errorlevel 1 node download-hd.js
if errorlevel 1 goto fail
echo.
echo --- [7/8] compress images ^(skips already done^) ---
node --use-system-ca compress-images.js
if errorlevel 1 node compress-images.js
if errorlevel 1 goto fail
echo.
echo --- [8/8] check data + prerender ---
node check-data.js
if errorlevel 1 goto fail
node prerender.js
if errorlevel 1 goto fail
echo.
echo ==================================================
echo   ALL DONE.
echo ==================================================
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 0
:fail
echo.
echo [X] Something failed. Read the messages above.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 1
