@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
set "NOPAUSE=%~1"
if defined SS_NOPAUSE set "NOPAUSE=nopause"
echo ==================================================
echo   Build React edition and publish with git push
echo   Live data in D1 is never read, overwritten or committed
echo ==================================================
echo.
where node >nul 2>&1 || goto noNode
where git >nul 2>&1 || goto noGit
if not exist ".git" goto noGit
git remote get-url origin >nul 2>&1 || git remote add origin https://github.com/yizhishan-zzz/stellasora-team-cn.git
where npm.cmd >nul 2>&1 || goto noNpm
pushd web || goto fail
if not exist "node_modules\vite\bin\vite.js" (
  echo [SETUP] Installing web build dependencies ...
  call npm.cmd ci --no-audit --no-fund || goto failBuild
 )
echo --- [1/4] Type-check + Vite production build ---
call npm.cmd run build || goto failBuild
echo --- [2/4] Sync static release to repository root ---
call npm.cmd run release:sync || goto failBuild
echo --- [3/4] Preflight release checks ---
call npm.cmd run release:check || goto failBuild
popd
if /i "%SS_DRY_RUN%"=="1" goto dryRun
echo --- [4/4] Commit + push source and generated static release ---
git add -A
git diff --cached --quiet
if errorlevel 1 git -c user.name="yizhishan_zzz" -c user.email="3910443008@qq.com" commit -m "release: React merged edition with D1 backend" || goto failCommit
git fetch origin main || goto failPush
git merge --no-edit -X ours origin/main || goto failMerge
git push origin main || goto failPush
echo [OK] Git push completed. Cloudflare Pages is deploying ...
node tools\check-deploy.js 180 || goto deployLate
echo [OK] Live site verified. D1 data was not touched by this release.
goto done
:dryRun
echo [DRY RUN] Build and staging checks passed. No commit, push or deployment performed.
goto done
:noNode
echo [X] Node.js was not found in PATH.
goto fail
:noNpm
echo [X] npm.cmd was not found in PATH.
goto fail
:noGit
echo [X] Git repository not found.
goto fail
:failBuild
popd 2>nul
echo [X] Build or release preflight failed. Nothing was committed or pushed.
goto fail
:failCommit
echo [X] Git commit failed. Nothing was pushed.
goto fail
:failMerge
git merge --abort >nul 2>&1
echo [X] Could not merge origin/main. Nothing was pushed.
goto fail
:failPush
echo [X] Git push failed. Check network or GitHub credentials; static release is ready locally.
goto fail
:deployLate
echo [!] Git push succeeded but live verification is not ready yet. Check Cloudflare Pages deployments.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 1
:fail
echo.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 1
:done
echo.
if /i not "%NOPAUSE%"=="nopause" pause
exit /b 0
