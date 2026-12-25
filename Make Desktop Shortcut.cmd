@echo off
cd /d "%~dp0"
set "HERE=%~dp0"
rem The new screens. Not the packaged exe: it starts without ND_UI=new, so it loads the old screens.
set "TARGET=%~dp0Open New Dashboard.cmd"
set "ICON=%~dp0assets\app-icon.ico"
rem Paths go through environment variables so a folder name with an apostrophe (Colin's Dome) cannot break PowerShell.
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([Environment]::GetFolderPath('Desktop')+'\Network Dashboard.lnk'); $s.TargetPath=$env:TARGET; $s.WorkingDirectory=$env:HERE; $s.IconLocation=$env:ICON; $s.WindowStyle=7; $s.Description='Network Dashboard'; $s.Save()"
if errorlevel 1 (echo The shortcut could not be made. Copy the message above into chat.) else (echo Desktop shortcut "Network Dashboard" created, pointing at %TARGET%)
pause
