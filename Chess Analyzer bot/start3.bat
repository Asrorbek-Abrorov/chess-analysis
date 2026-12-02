@echo off
setlocal EnableExtensions DisableDelayedExpansion
cd /d "%~dp0"
title Chess analysis bot

rem ============================================================================
rem  Starts the bot and restarts it after a crash.
rem
rem  Private files live outside OneDrive, in %LOCALAPPDATA%\ChessBot by default:
rem      bot.env     settings (see .env.example)
rem      chess.db    the database
rem      logs\       bot.log
rem  Set CHESS_BOT_HOME to use another folder.
rem
rem  It stops instead of restarting when the setup is wrong (no token, no Python)
rem  or when the bot fails three times in a row within a minute of starting.
rem ============================================================================

if not defined CHESS_BOT_HOME set "CHESS_BOT_HOME=%LOCALAPPDATA%\ChessBot"
if not defined RESTART_WAIT set "RESTART_WAIT=15"

rem ---- settings file: NAME=value lines, "#" starts a comment ----
rem ---- a variable already set in Windows wins over the file  ----
set "ENV_FILE="
if exist "%CHESS_BOT_HOME%\bot.env" set "ENV_FILE=%CHESS_BOT_HOME%\bot.env"
if not defined ENV_FILE if exist "%~dp0.env" set "ENV_FILE=%~dp0.env"
if defined ENV_FILE for /f "usebackq eol=# tokens=1,* delims==" %%A in ("%ENV_FILE%") do if not defined %%A set "%%A=%%B"

rem ---- Python ----
set "PY=python"
if exist "%~dp0.venv\Scripts\python.exe" set "PY=%~dp0.venv\Scripts\python.exe"
"%PY%" --version >nul 2>&1
if errorlevel 1 goto no_python
if not exist "%~dp0bot.py" goto no_bot

rem ---- token ----
if defined BOT_TOKEN goto token_ok
if exist "%~dp0token.txt" goto token_in_folder
goto no_token
:token_in_folder
echo NOTE: using token.txt from this folder. This folder is synced by OneDrive;
echo       move the token into "%CHESS_BOT_HOME%\bot.env" as BOT_TOKEN=...
:token_ok

rem ---- database ----
if defined CHESS_DB goto db_set
if exist "%CHESS_BOT_HOME%\chess.db" set "CHESS_DB=%CHESS_BOT_HOME%\chess.db"
if defined CHESS_DB goto db_set
echo NOTE: using chess.db in this folder, which is synced by OneDrive.
goto db_ok
:db_set
for %%F in ("%CHESS_DB%") do if not exist "%%~dpF" goto bad_db
if not exist "%CHESS_DB%" echo NOTE: "%CHESS_DB%" does not exist yet. The bot will start with an empty database.
:db_ok

rem ---- log file ----
set "LOG_DIR=%CHESS_BOT_HOME%\logs"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%" 2>nul
if not exist "%LOG_DIR%" set "LOG_DIR=%~dp0logs"
if not exist "%LOG_DIR%" mkdir "%LOG_DIR%" 2>nul
set "LOG=%LOG_DIR%\bot.log"
for %%F in ("%LOG%") do if exist "%LOG%" if %%~zF GTR 5000000 move /y "%LOG%" "%LOG%.old" >nul

set "PYTHONUNBUFFERED=1"
set "PYTHONUTF8=1"
set "FAST=0"

:run
set "T0=0"
set "T1=0"
call :now T0
echo [%date% %time%] starting bot>>"%LOG%"
echo.
echo Bot is running. Press Ctrl+C to stop.
echo Log file: %LOG%
"%PY%" bot.py >>"%LOG%" 2>&1
set "CODE=%ERRORLEVEL%"
call :now T1
set /a RAN=T1-T0
echo [%date% %time%] bot exited with code %CODE% after %RAN% s>>"%LOG%"

if "%CODE%"=="0" goto stopped
if "%CODE%"=="-1073741510" goto stopped
if %RAN% LSS 60 (set /a FAST+=1) else (set "FAST=0")
if %FAST% GEQ 3 goto giving_up
echo Bot stopped unexpectedly (code %CODE%). Restarting in %RESTART_WAIT% seconds...
timeout /t %RESTART_WAIT% /nobreak >nul 2>&1 || ping -n %RESTART_WAIT% 127.0.0.1 >nul
goto run

:stopped
echo Bot stopped.
goto end

:giving_up
echo.
echo The bot failed three times in a row right after starting, so it will not be
echo restarted again. Last lines of the log:
echo.
powershell -NoProfile -Command "Get-Content -LiteralPath $env:LOG -Tail 15" 2>nul
echo.
echo Full log: %LOG%
goto fatal

:no_python
echo Python was not found. Install Python, or create a .venv in this folder.
goto fatal

:no_bot
echo bot.py is missing from "%~dp0".
goto fatal

:no_token
echo No bot token found.
echo Create "%CHESS_BOT_HOME%\bot.env" with a line  BOT_TOKEN=your-token
echo (see .env.example), then start this file again.
goto fatal

:bad_db
echo The folder for the database does not exist: "%CHESS_DB%"
echo Create the folder or fix CHESS_DB in "%CHESS_BOT_HOME%\bot.env".
goto fatal

:fatal
echo.
pause
endlocal
exit /b 1

:end
endlocal
exit /b 0

rem ---- seconds since 1970 into the variable named by %1 ----
:now
for /f %%T in ('powershell -NoProfile -Command "[DateTimeOffset]::UtcNow.ToUnixTimeSeconds()" 2^>nul') do set "%1=%%T"
exit /b 0
