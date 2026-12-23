@echo off
setlocal
cd /d "%~dp0.."
set "NOPAUSE=%~1"
if defined SS_NOPAUSE set "NOPAUSE=nopause"
set "REPO=https://github.com/yizhishan-zzz/stellasora-team-cn.git"
set "BACKUP=assets\data\_backup\cloud_before_overwrite"
set "T0=%TIME%"

echo ==================================================
echo   FULL SYNC: LOCAL  -^>  LIVE SITE
echo   Warning: local files OVERWRITE the repo version.
echo   Folder: %CD%
echo ==================================================
echo.
if not exist ".git" goto noGit
where node >nul 2>&1
if errorlevel 1 goto noNode

echo --- Step 1/6: back up the current remote data ---
if not exist "%BACKUP%" mkdir "%BACKUP%"
git fetch origin main >nul 2>&1
if errorlevel 1 goto noNet
for %%F in (preset-teams updates char-meta char-builds char-emblems) do call :backupOne %%F
echo   [OK] remote data saved to %BACKUP%
echo.

echo --- Step 2/6: check data files ---
node tools\check-data.js
if errorlevel 1 goto badData
node tools\bat-lint.js >nul 2>&1
if errorlevel 1 goto badBat
echo   [OK] data and scripts look fine
echo.

echo --- Step 3/6: commit local changes ---
git add -A
git -c user.name="yizhishan_zzz" -c user.email="3910443008@qq.com" commit -q -m "local full sync to live" >nul 2>&1
echo   [OK] committed
echo.

echo --- Step 4/6: merge remote commits, LOCAL WINS ---
git merge --no-edit -s ours origin/main >nul 2>&1
if errorlevel 1 goto mergeFail
echo   [OK] merged ^(entire local tree kept; remote-only changes are ignored^)
echo.

echo --- Step 5/6: push ---
git push origin main
if errorlevel 1 (
  echo   [!] First push failed. Refreshing remote and retrying once ...
  git fetch origin main
  if errorlevel 1 goto pushFail
  git merge --no-edit -s ours origin/main >nul 2>&1
  if errorlevel 1 goto mergeFail
  git push origin main
  if errorlevel 1 goto pushFail
)
echo   [OK] pushed
echo.

echo --- Step 6/6: verify the live site ---
node tools\verify-push.js
node --use-system-ca tools\check-deploy.js 180
if errorlevel 1 goto deployLate
echo.
echo ==================================================
echo   DONE. Started %T0%  Finished %TIME%
echo   Site: https://stellasora-team-cn.pages.dev
echo   Press Ctrl+Shift+R on the site if it still looks old.
echo ==================================================
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 0

:backupOne
git show origin/main:assets/data/%~1.json > "%BACKUP%\%~1.json" 2>nul
exit /b 0

:noGit
echo [X] .git not found.
goto fail

:noNode
echo [X] node.js not found in PATH.
goto fail

:noNet
echo [X] Cannot reach GitHub. Check your network and run again.
goto fail

:badData
echo.
echo [X] Data file is broken. Upload cancelled so the site stays working.
goto fail

:badBat
echo.
echo [X] Some .bat script is broken. Upload cancelled.
goto fail

:mergeFail
git merge --abort >nul 2>&1
echo.
echo [X] Merge failed. Nothing was pushed.
echo     Run this file again; if it keeps failing, ask the assistant.
goto fail

:deployLate
echo.
echo ==================================================
echo   Pushed, but the live site did not pass verification yet.
echo   1. Cloudflare Pages may still be building - check again shortly.
echo   2. Open Cloudflare Pages - Deployments and check for a failed build.
echo   3. Hard refresh the site with Ctrl+Shift+R.
echo ==================================================
goto fail

:pushFail
echo.
echo [X] Push failed. Common reasons:
echo     1. Network problem - run this file again
echo     2. Token expired or lacks Contents write permission
goto fail

:fail
echo.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 1
