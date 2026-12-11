@echo off
rem Stops Marginalia. Works in plain cmd.exe; no PowerShell needed.
setlocal EnableExtensions
rem when double-clicked, keep the window open at the end so messages can be read
set "DBL="
echo %cmdcmdline% | find /i "/c" >nul && set "DBL=1"
cd /d "%~dp0"
if "%PORT%"=="" set "PORT=8787"
set "FOUND="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":%PORT% .*LISTENING"') do (
  set "FOUND=1"
  taskkill /PID %%P /T /F >nul 2>nul
)
rem close the minimised window that held the server, if it is still open
taskkill /FI "WINDOWTITLE eq Marginalia server*" /T /F >nul 2>nul
if exist ".run\server.pid" del ".run\server.pid" >nul 2>nul
if defined FOUND (echo Marginalia stopped.) else (echo Marginalia is not running on port %PORT%.)
set "RC=0" & goto fin
:fin
if defined DBL pause
exit /b %RC%
