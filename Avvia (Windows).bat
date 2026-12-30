@echo off
cd /d "%~dp0"
title Gestionale - non chiudere questa finestra
if exist "runtime\node.exe" goto run
where node >nul 2>nul
if %errorlevel%==0 (
  node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" && (
    node app\server.js
    goto end
  )
)
powershell -NoProfile -ExecutionPolicy Bypass -File "strumenti\scarica-node.ps1"
if errorlevel 1 goto end
:run
"runtime\node.exe" app\server.js
:end
pause
