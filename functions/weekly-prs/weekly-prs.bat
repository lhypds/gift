@echo off
rem Script to list PRs by an author for a chosen week, grouped by date. The
rem Windows twin of weekly-prs.sh.
rem Usage: weekly-prs.bat [--repos=owner/repo1,owner/repo2] [--author=login] [--weeks=N] [-v]
rem   --repos=owner/repo1,owner/repo2 : comma-separated list of repositories to query
rem                                     (default: %GIFT_REPOS%)
rem   --author=login                  : GitHub login to list PRs for (default: %GIFT_AUTHOR%)
rem   --weeks=N                       : how many weeks back, skips the prompt
rem   -v                              : verbose mode (show PR number, state, and URL)
setlocal EnableExtensions DisableDelayedExpansion

set "REPOS="
set "AUTHOR=%GIFT_AUTHOR%"
set "WEEKS_AGO="
set "VERBOSE="

rem cmd splits an unquoted --repos=a/b,c/d into separate arguments at the `=`
rem and at each `,`. So a flag's value is taken from after its `=` when the
rem argument arrived whole (quoted), and from the arguments that follow it
rem otherwise; for --repos that is every argument up to the next flag.
set "TAKING="
:parse
if "%~1"=="" goto parsed
set "ARG=%~1"
shift
if /i "%ARG:~0,8%"=="--repos=" set "REPOS=%ARG:~8%" & set "TAKING=" & goto parse
if /i "%ARG:~0,9%"=="--author=" set "AUTHOR=%ARG:~9%" & set "TAKING=" & goto parse
if /i "%ARG:~0,8%"=="--weeks=" set "WEEKS_AGO=%ARG:~8%" & set "TAKING=" & goto parse
if /i "%ARG%"=="--repos" set "REPOS=" & set "TAKING=repos" & goto parse
if /i "%ARG%"=="--author" set "TAKING=author" & goto parse
if /i "%ARG%"=="--weeks" set "TAKING=weeks" & goto parse
if /i "%ARG%"=="-v" set "VERBOSE=1" & set "TAKING=" & goto parse
if /i "%ARG%"=="-h" goto usage
if /i "%ARG%"=="--help" goto usage
if "%ARG:~0,1%"=="-" goto unknown
if "%TAKING%"=="repos" set "REPOS=%REPOS% %ARG%" & goto parse
if "%TAKING%"=="author" set "AUTHOR=%ARG%" & set "TAKING=" & goto parse
if "%TAKING%"=="weeks" set "WEEKS_AGO=%ARG%" & set "TAKING=" & goto parse
goto unknown
:parsed

rem Fall back to the repositories configured for this function
if not defined REPOS set "REPOS=%GIFT_REPOS%"

rem Commas and spaces both separate repositories from here on.
set "REPO_LIST="
if defined REPOS for %%r in (%REPOS%) do call :add_repo "%%~r"

rem Validate repos
if not defined REPO_LIST (
    echo Error: No repositories specified.
    echo   Pass --repos=owner/repo1,owner/repo2, or set repos under functions.weekly-prs in config.json
    exit /b 1
)

rem Validate author
if not defined AUTHOR (
    echo Error: No author specified.
    echo   Pass --author=login, or set author under functions.weekly-prs in config.json
    exit /b 1
)

rem Ask user how many weeks ago
echo === PRs by %AUTHOR% ===
echo Repositories: %REPO_LIST%
echo.

if not defined WEEKS_AGO set /p "WEEKS_AGO=How many weeks ago? (default: 1, 0 = current week, 1 = last week, 2 = week before last, ...): "
if not defined WEEKS_AGO set "WEEKS_AGO=1"

rem Validate input: nothing may be left once the digits are taken away.
set "WEEKS_AGO=%WEEKS_AGO:"=%"
if not defined WEEKS_AGO goto bad_weeks
set "WEEKS_AGO=%WEEKS_AGO: =%"
if not defined WEEKS_AGO goto bad_weeks
for /f "delims=0123456789" %%x in ("%WEEKS_AGO%") do goto bad_weeks

rem Check if gh is installed
where gh >nul 2>nul
if errorlevel 1 (
    echo Error: GitHub CLI ^(gh^) is not installed.
    echo Please install it from: https://cli.github.com/  ^(winget install GitHub.cli^)
    exit /b 1
)

rem Calculate week range: Monday of the chosen week to its Sunday, or to today
rem for the current week. cmd has no date arithmetic of its own, so PowerShell
rem does it.
set "WEEK_START="
for /f "usebackq tokens=1-3" %%a in (`powershell -NoProfile -Command "$t=(Get-Date).Date; $m=$t.AddDays(-(([int]$t.DayOfWeek+6) %% 7)-7*%WEEKS_AGO%); '{0:yyyy-MM-dd} {1:yyyy-MM-dd} {2:yyyy-MM-dd}' -f $m,$m.AddDays(6),$t"`) do (
    set "WEEK_START=%%a"
    set "WEEK_END=%%b"
    set "TODAY=%%c"
)
if not defined WEEK_START (
    echo Error: could not work out the week - PowerShell is needed for the dates.
    exit /b 1
)
if "%WEEKS_AGO%"=="0" set "WEEK_END=%TODAY%"

echo.
if "%WEEKS_AGO%"=="0" (
    echo === PRs by %AUTHOR% - Current Week ===
) else (
    echo === PRs by %AUTHOR% - %WEEKS_AGO% week^(s^) ago ===
)
echo Week: %WEEK_START% to %WEEK_END%
echo.

rem Titles are UTF-8 as gh prints them; read and print them as that, and put
rem the console back as it was afterwards.
set "OLD_CP="
for /f "tokens=2 delims=:" %%c in ('chcp') do set "OLD_CP=%%c"
if defined OLD_CP set "OLD_CP=%OLD_CP: =%"
if defined OLD_CP set "OLD_CP=%OLD_CP:.=%"
chcp 65001 >nul

set "OUT_FILE=%TEMP%\gift-weekly-prs-%RANDOM%.tsv"
set "ERR_FILE=%TEMP%\gift-weekly-prs-%RANDOM%.err"

rem Get PRs from the author for the chosen week, for each repo
for %%r in (%REPO_LIST%) do call :repo "%%~r"

del "%OUT_FILE%" "%ERR_FILE%" >nul 2>nul
if defined OLD_CP chcp %OLD_CP% >nul
exit /b 0

rem ---------------------------------------------------------------------------

:add_repo
if "%~1"=="" exit /b 0
if defined REPO_LIST (set "REPO_LIST=%REPO_LIST% %~1") else set "REPO_LIST=%~1"
exit /b 0

:repo
echo --- %~1 ---

rem gh's own --jq does the parsing, so jq itself is not needed here. One PR a
rem line, tab-separated, oldest day first: date, number, state, URL, title.
gh pr list -R "%~1" --state all --search "author:%AUTHOR% created:%WEEK_START%..%WEEK_END%" --json number,title,createdAt,url,state --limit 100 --jq "sort_by(.createdAt[0:10]) | .[] | [.createdAt[0:10], .number, .state, .url, .title] | @tsv" > "%OUT_FILE%" 2> "%ERR_FILE%"
if errorlevel 1 (
    echo Error fetching PRs for %~1. Make sure you're authenticated with GitHub CLI.
    echo.
    echo Error details:
    type "%ERR_FILE%"
    echo.
    exit /b 0
)

rem Group by date: a heading whenever the date changes. Delayed expansion is on
rem only around the printing, so a `!` in a title survives.
set "PREV="
for /f "usebackq tokens=1-4* delims=	" %%a in ("%OUT_FILE%") do (
    set "PR_DATE=%%a"
    set "PR_NUMBER=%%b"
    set "PR_STATE=%%c"
    set "PR_URL=%%d"
    set "PR_TITLE=%%e"
    setlocal EnableDelayedExpansion
    if not "!PR_DATE!"=="!PREV!" (
        if defined PREV echo.
        echo Date: !PR_DATE!
    )
    if defined VERBOSE (
        echo   - #!PR_NUMBER! [!PR_STATE!]: !PR_TITLE!
        echo     !PR_URL!
    ) else (
        echo   - !PR_TITLE!
    )
    endlocal
    set "PREV=%%a"
)

if not defined PREV echo No PRs found for author %AUTHOR% during the selected week.
echo.
exit /b 0

:bad_weeks
echo Error: Please enter a non-negative integer.
exit /b 1

:unknown
echo Unknown option: %ARG%
call :print_usage
exit /b 2

:usage
call :print_usage
exit /b 0

:print_usage
echo Usage: %~nx0 [--repos=owner/repo1,owner/repo2] [--author=login] [--weeks=N] [-v]
echo   --repos=owner/repo1,owner/repo2 : comma-separated list of repositories to query
echo                                     (default: %%GIFT_REPOS%%)
echo   --author=login                  : GitHub login to list PRs for (default: %%GIFT_AUTHOR%%)
echo   --weeks=N                       : how many weeks back, skips the prompt
echo   -v                              : verbose mode (show PR number, state, and URL)
exit /b 0
