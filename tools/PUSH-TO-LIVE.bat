@echo off
call "%~dp0PUSH-TO-GITHUB.bat" %*
exit /b %errorlevel%
