@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo First run: installing Electron, this takes a minute...
  call npm install
)
if not exist "dist-ui\index.html" (
  echo The new dashboard is not built yet. Run "npm run ui:build" in this folder first.
  pause
  exit /b 1
)
set ND_UI=new
call npm start
