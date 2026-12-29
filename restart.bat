@echo off
rem Pull the latest code, then restart the hooks server under PM2. The Windows
rem twin of restart.sh.
setlocal EnableExtensions

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

echo Restarting...

cd /d "%ROOT%"

rem A release zip has no history to pull from - degrade to just restarting on
rem whatever is already on disk, rather than failing on `git pull`.
if not exist ".git\" (
    echo Not a git checkout - skipping pull and rebuild.
    goto start
)

echo Pulling latest code...
git pull --ff-only
if errorlevel 1 exit /b 1

rem web\dist (the built dashboard) is git-ignored, so it has to be rebuilt here
rem after every pull, not just when a dependency changes.
echo Installing dependencies and rebuilding the dashboard...
call pnpm install
if errorlevel 1 exit /b 1
call pnpm run build
if errorlevel 1 exit /b 1

:start
call "%ROOT%\start.bat"
exit /b %errorlevel%
