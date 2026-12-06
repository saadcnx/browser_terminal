@echo off
setlocal
cd /d "%~dp0"

if not exist config.json (
  if exist config.example.json (
    copy config.example.json config.json >nul
    echo Created config.json from config.example.json
    echo Edit agentToken in config.json before running again.
    pause
    exit /b 0
  )
)

if not exist node_modules (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (
    echo npm install failed
    pause
    exit /b 1
  )
)

node agent.js
pause