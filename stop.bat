@echo off
rem Stop the hooks server. The process name comes from PM2_NAME in gift's
rem configuration - config.json in this folder. The Windows twin of stop.sh.
setlocal EnableExtensions

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

echo Stopping...

set "PM2_NAME="
for /f "usebackq delims=" %%v in (`node "%ROOT%\utils\config.js" get PM2_NAME gift 2^>nul`) do set "PM2_NAME=%%v"
if not defined PM2_NAME set "PM2_NAME=gift"

set "STOPPED="
call pm2 stop "%PM2_NAME%" >nul 2>nul
if not errorlevel 1 set "STOPPED=%PM2_NAME%"

rem The process was called gift-webhooks before GitHub became one trigger among
rem four. `gift stop` should still stop one left running under that name.
if /i "%PM2_NAME%"=="gift-webhooks" goto report
call pm2 stop "gift-webhooks" >nul 2>nul
if errorlevel 1 goto report
if defined STOPPED (
    set "STOPPED=%STOPPED% and gift-webhooks"
) else (
    set "STOPPED=gift-webhooks"
)

:report
if defined STOPPED (
    echo Stopped %STOPPED%.
) else (
    echo %PM2_NAME% was not running
)
exit /b 0
