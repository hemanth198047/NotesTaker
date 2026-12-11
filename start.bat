@echo off
rem Starts Marginalia (app + sync server) in the background. Works in plain cmd.exe; no PowerShell needed.
rem Settings (optional, set before running): PORT (default 8787), HOST, SYNC_DB, PUBLIC_ORIGIN, AI_API_KEY ...
setlocal EnableExtensions
rem when double-clicked, keep the window open at the end so messages can be read
set "DBL="
echo %cmdcmdline% | find /i "/c" >nul && set "DBL=1"
cd /d "%~dp0"
if "%PORT%"=="" set "PORT=8787"
if not exist ".run" mkdir ".run"

rem 1. Already running?
set "RUNNING="
for /f "tokens=5" %%P in ('netstat -ano ^| findstr /R /C:":%PORT% .*LISTENING"') do set "RUNNING=%%P"
if defined RUNNING (
  if exist ".run\server.pid" (
    echo Marginalia is already running at http://localhost:%PORT%/
    set "RC=0" & goto fin
  )
  echo ERROR: Port %PORT% is already used by another program. Set a different one first, for example: set PORT=8800
  set "RC=1" & goto fin
)

rem 2. Node.js 22.5 or newer
where node >nul 2>nul || (echo ERROR: Node.js is not installed. Install Node.js 22 LTS or newer from https://nodejs.org/ and run this again. & set "RC=1" & goto fin)
where npm >nul 2>nul || (echo ERROR: npm is not installed. It comes with Node.js. & set "RC=1" & goto fin)
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=5)?0:1)" || (echo ERROR: This Node.js is too old. Marginalia needs Node.js 22.5 or newer: https://nodejs.org/ & set "RC=1" & goto fin)

rem 3. Install packages when missing or when package-lock.json changed
set "NEED_INSTALL="
if not exist "node_modules\.package-lock.json" set "NEED_INSTALL=1"
if not defined NEED_INSTALL node -e "const f=require('fs');process.exit(f.statSync('package-lock.json').mtimeMs>f.statSync('node_modules/.package-lock.json').mtimeMs?0:1)" && set "NEED_INSTALL=1"
if defined NEED_INSTALL (
  echo Installing packages ^(first run, takes a minute^)...
  if exist package-lock.json (call npm ci --no-audit --no-fund) else (call npm install --no-audit --no-fund)
  if errorlevel 1 (echo ERROR: Installing packages failed. & set "RC=1" & goto fin)
)

rem 4. Build the app when it has never been built or the source is newer than the build
set "NEED_BUILD="
if not exist "dist\index.html" set "NEED_BUILD=1"
if not defined NEED_BUILD node -e "const f=require('fs'),p=require('path');const t=f.statSync('dist/index.html').mtimeMs;const w=d=>f.readdirSync(d,{withFileTypes:true}).some(e=>e.isDirectory()?w(p.join(d,e.name)):f.statSync(p.join(d,e.name)).mtimeMs>t);const one=x=>f.existsSync(x)&&f.statSync(x).mtimeMs>t;process.exit(w('src')||w('public')||['index.html','share.html','plugin-host.html','vite.config.ts','package.json'].some(one)?0:1)" && set "NEED_BUILD=1"
if defined NEED_BUILD (
  echo Building the app...
  call npm run build
  if errorlevel 1 (echo ERROR: The build failed. See the messages above. & set "RC=1" & goto fin)
)

rem 5. Start in the background (a minimised window that stops with stop.bat)
echo started> ".run\server.pid"
start "Marginalia server" /min cmd /c "node --disable-warning=ExperimentalWarning server\index.mjs >> .run\server.log 2>&1"
set /a TRIES=0
:wait
set /a TRIES+=1
node -e "require('http').get('http://127.0.0.1:%PORT%/api/health',r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))" >nul 2>nul && goto up
if %TRIES% GEQ 60 goto failed
ping -n 2 127.0.0.1 >nul
goto wait
:up
echo Marginalia is running at http://localhost:%PORT%/   ^(log: .run\server.log, stop with stop.bat^)
set "RC=0" & goto fin
:failed
del ".run\server.pid" >nul 2>nul
echo ERROR: The server did not start. Last lines of .run\server.log:
if exist ".run\server.log" powershell -NoProfile -Command "Get-Content .run\server.log -Tail 15" 2>nul
set "RC=1" & goto fin
:fin
if defined DBL pause
exit /b %RC%
