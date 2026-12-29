@echo off
rem Start the hooks server under PM2. Settings come from gift's configuration:
rem config.json in this folder. The Windows twin of start.sh.
setlocal EnableExtensions

set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

cd /d "%ROOT%"

where node >nul 2>nul
if errorlevel 1 (
    echo node not found - run setup.bat first 1>&2
    exit /b 1
)

where pm2 >nul 2>nul
if errorlevel 1 (
    echo pm2 not found - install it with: npm install -g pm2 1>&2
    exit /b 1
)

rem One reader for both files, so this script and the server never disagree
rem about what is configured.
set "PM2_NAME="
for /f "usebackq delims=" %%v in (`node "%ROOT%\utils\config.js" get PM2_NAME gift`) do set "PM2_NAME=%%v"
if not defined PM2_NAME set "PM2_NAME=gift"

rem gift's PM2 process used to be called gift-webhooks, back when GitHub was the
rem only thing it listened to. One left running under the old name would still
rem hold the port, and the new one would fail to bind with nothing saying why.
set "LEGACY_NAME=gift-webhooks"
if /i "%PM2_NAME%"=="%LEGACY_NAME%" goto legacy_done
call pm2 describe "%LEGACY_NAME%" >nul 2>nul
if errorlevel 1 goto legacy_done
echo Removing the old '%LEGACY_NAME%' process - it is now '%PM2_NAME%'.
call pm2 delete "%LEGACY_NAME%" >nul
:legacy_done

rem The GitHub trigger rejects every delivery without a secret, and the other
rem three triggers do not need one at all - so this is a warning rather than a
rem refusal to start.
set "SECRET="
for /f "usebackq delims=" %%v in (`node "%ROOT%\utils\config.js" get GITHUB_WEBHOOK_SECRET`) do set "SECRET=set"
if not defined SECRET (
    echo warning: GITHUB_WEBHOOK_SECRET is not configured - GitHub deliveries will all be rejected. 1>&2
    echo          Add github_webhook_secret under triggers.github in %ROOT%\config.json ^(`gift config`^). 1>&2
)
set "SECRET="

call pm2 describe "%PM2_NAME%" >nul 2>nul
if errorlevel 1 (
    echo Starting...
) else (
    echo Restarting...
    rem PM2 restart keeps the entrypoint it cached when the process was created.
    rem Recreate the entry so changes in ecosystem.config.cjs and removed
    rem environment variables take effect.
    call pm2 delete "%PM2_NAME%" >nul
)
call pm2 start ecosystem.config.cjs --only "%PM2_NAME%" --update-env
if errorlevel 1 exit /b 1

rem Read the listener settings for display
set "PORT=3999"
set "HOST=127.0.0.1"
set "HOOK_PATH=/hooks/github"
for /f "usebackq delims=" %%v in (`node "%ROOT%\utils\config.js" get PORT 3999`) do set "PORT=%%v"
for /f "usebackq delims=" %%v in (`node "%ROOT%\utils\config.js" get GIFT_SERVE_HOST 127.0.0.1`) do set "HOST=%%v"
for /f "usebackq delims=" %%v in (`node "%ROOT%\utils\config.js" get GIFT_SERVE_PATH /hooks/github`) do set "HOOK_PATH=%%v"

set "BASE=http://%HOST%:%PORT%"
echo gift hooks listening on %BASE%
echo health check: %BASE%/health
echo GitHub endpoint: %BASE%%HOOK_PATH%
exit /b 0
