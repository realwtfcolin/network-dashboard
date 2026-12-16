@echo off
cd /d "%~dp0"
rem Installs the packaging tool if it is missing, then builds the portable exe.
set CSC_IDENTITY_AUTO_DISCOVERY=false
if not exist "node_modules\electron-builder" (
  echo Installing the packaging tool first, this takes a minute or two...
  call npm install
)
call npm run package
if exist "release\Network Dashboard.exe" (
  echo.
  echo Done. Your app is here: release\Network Dashboard.exe
) else (
  echo.
  echo Packaging failed: release\Network Dashboard.exe was not created.
  echo Copy the message above into chat so it can be fixed.
  echo If it mentions symbolic links or a privilege, turn on Windows Developer Mode and try again.
)
pause
