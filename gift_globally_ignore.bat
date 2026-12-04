@echo off
REM ============================================================
REM  gift_globally_ignore.bat
REM  Sets up a global Git ignore file so common OS / editor
REM  junk files are ignored in every repository on this machine.
REM ============================================================

setlocal

REM Location of the global gitignore file
set "GITIGNORE_GLOBAL=%USERPROFILE%\.gitignore_global"

echo Creating global gitignore at "%GITIGNORE_GLOBAL%" ...

REM (Re)write the global gitignore with common patterns
(
    echo # ===== OS files =====
    echo Thumbs.db
    echo ehthumbs.db
    echo Desktop.ini
    echo $RECYCLE.BIN/
    echo .DS_Store
    echo .DS_Store?
    echo ._*
    echo .Spotlight-V100
    echo .Trashes
    echo.
    echo # ===== Editor / IDE =====
    echo .vscode/
    echo .idea/
    echo *.swp
    echo *.swo
    echo *~
    echo *.sublime-workspace
    echo.
    echo # ===== Logs / temp =====
    echo *.log
    echo *.tmp
    echo *.bak
) > "%GITIGNORE_GLOBAL%"

REM Tell Git to use it globally
git config --global core.excludesfile "%GITIGNORE_GLOBAL%"

if %ERRORLEVEL% neq 0 (
    echo.
    echo ERROR: could not configure git. Is Git installed and on PATH?
    endlocal
    exit /b 1
)

echo.
echo Done. Global gitignore configured:
git config --global --get core.excludesfile

endlocal
