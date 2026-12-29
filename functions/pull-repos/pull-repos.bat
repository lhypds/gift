@echo off
rem Recursively find git repositories (directories containing a .git folder)
rem and run `git pull` in each one. Supports a dry-run mode. The Windows twin
rem of pull-repos.sh.
rem Usage: pull-repos.bat [--dir=PATH] [-n|--dry-run] [-h|--help]
setlocal EnableExtensions DisableDelayedExpansion

set "DRY_RUN=0"
set "WORK_DIR=%GIFT_PULL_DIR%"

rem cmd splits an unquoted --dir=PATH into two arguments at the `=`, so the
rem value is taken from either place: after the `=`, or from the next argument.
:parse
if "%~1"=="" goto parsed
set "ARG=%~1"
if /i "%ARG:~0,6%"=="--dir=" (
    set "WORK_DIR=%ARG:~6%"
    shift
    goto parse
)
if /i "%ARG%"=="--dir" (
    set "WORK_DIR=%~2"
    shift
    shift
    goto parse
)
if /i "%ARG%"=="-n" set "DRY_RUN=1" & shift & goto parse
if /i "%ARG%"=="--dry-run" set "DRY_RUN=1" & shift & goto parse
if /i "%ARG%"=="-h" goto usage
if /i "%ARG%"=="--help" goto usage
if "%ARG%"=="--" goto parsed
if "%ARG:~0,1%"=="-" (
    echo Unknown option: %ARG% 1>&2
    call :print_usage
    exit /b 2
)
:parsed

if not defined WORK_DIR goto search

rem A `~` read from the configuration is a literal character here, so it is
rem spelled out as the user's home folder.
if "%WORK_DIR%"=="~" set "WORK_DIR=%USERPROFILE%"
if "%WORK_DIR:~0,2%"=="~/" set "WORK_DIR=%USERPROFILE%\%WORK_DIR:~2%"
if "%WORK_DIR:~0,2%"=="~\" set "WORK_DIR=%USERPROFILE%\%WORK_DIR:~2%"

cd /d "%WORK_DIR%" 2>nul
if not errorlevel 1 goto search
echo Error: cannot enter '%WORK_DIR%' (from --dir or GIFT_PULL_DIR). 1>&2
exit /b 1

:search
echo Searching for git repositories under: %CD%

set "FOUND=0"
set "FAILURES=0"

rem Every folder below this one, and this one, is asked whether it holds a .git
rem folder of its own.
for /r %%d in (.) do if exist "%%d\.git\" call :pull "%%~fd"

if "%FOUND%"=="0" (
    echo No git repositories found.
    exit /b 0
)

if not "%FAILURES%"=="0" (
    echo.
    echo Finished with %FAILURES% failures. 1>&2
    exit /b 2
)

echo.
echo All repositories updated successfully.
exit /b 0

:pull
set "FOUND=1"
echo.
echo ----
echo Repository: %~1
if "%DRY_RUN%"=="1" (
    echo [dry-run] git -C "%~1" pull --recurse-submodules --autostash
    exit /b 0
)
echo Running: git -C "%~1" pull --recurse-submodules --autostash
git -C "%~1" pull --recurse-submodules --autostash
if errorlevel 1 (
    echo ERROR: git pull failed for %~1 1>&2
    set /a FAILURES+=1
) else (
    echo OK: %~1
)
exit /b 0

:usage
call :print_usage
exit /b 0

:print_usage
echo Usage: %~nx0 [options]
echo.
echo Options:
echo     --dir=PATH      Folder to search (default: %%GIFT_PULL_DIR%%, else the current directory)
echo     -n, --dry-run   Show the git commands that would be executed without running them
echo     -h, --help      Show this help message
echo.
echo This script searches a directory recursively for directories named .git (i.e.
echo git repositories) and runs 'git pull --recurse-submodules --autostash' in each
echo repository's root. Without --dir it searches the current directory, unless
echo repo_root is set under functions.pull-repos in config.json.
exit /b 0
