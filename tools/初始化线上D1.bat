@echo off
setlocal EnableExtensions
cd /d "%~dp0.."
title Stellasora D1 initial setup - one time only
echo ==================================================
echo   One-time Cloudflare D1 setup for the React edition
echo   Uses your own Cloudflare login; stores no password here.
echo   Does NOT touch the existing KV statistics secrets.
echo ==================================================
echo.
where node >nul 2>&1 || goto noNode
where npx.cmd >nul 2>&1 || goto noNpx
set "WRANGLER=npx.cmd --yes wrangler@4"
call %WRANGLER% whoami >nul 2>&1
if errorlevel 1 (
  echo [1/5] Cloudflare login: finish the browser prompt ...
  call %WRANGLER% login || goto fail
 )
echo [1/5] Cloudflare account OK.
echo.
echo [2/5] Ensure D1 database exists: stellasora-teams
echo       If it already exists, this step can be skipped.
call %WRANGLER% d1 create stellasora-teams
echo.
echo [3/5] Apply schema + idempotent initial seed to D1
call %WRANGLER% d1 execute stellasora-teams --remote --yes --file=web/migrations/0001_init.sql || goto fail
node web\scripts\d1-provision.mjs || goto fail
call %WRANGLER% d1 execute stellasora-teams --remote --yes --file=web/.d1-seed.sql || goto fail
echo.
echo [4/5] Set the online admin write token (input is hidden, not stored in repo)
echo       Choose a long random value; keep it for the admin panel later.
call %WRANGLER% pages secret put ADMIN_API_TOKEN --project-name stellasora-team-cn
if errorlevel 1 echo [!] Secret was not set here. Add ADMIN_API_TOKEN in Pages Settings manually.
echo.
echo [5/5] FINAL CLOUD DASHBOARD CHECK (one time):
echo       Cloudflare Dashboard - Workers and Pages - stellasora-team-cn - Settings - Bindings
echo       Production D1 binding name MUST be exactly: DB
echo       Database: stellasora-teams (created above).
echo       Existing KV binding STATS and its original STATS_KEY stay unchanged.
echo.
echo [OK] If wrangler schema and seed commands succeeded and DB binding is set, D1 is ready.
echo      Then run tools\PUSH-TO-LIVE.bat and sign in with the original admin password.
pause
exit /b 0
:noNode
echo [X] Node.js was not found in PATH.
goto fail
:noNpx
echo [X] npx.cmd was not found in PATH.
:fail
echo.
echo [X] D1 setup did not finish. Nothing in GitHub was changed by this helper.
pause
exit /b 1
