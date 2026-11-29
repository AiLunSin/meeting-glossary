@echo off
rem One-click installer for Meeting Copilot.
rem Double-click to install v0.1.4 full to the default location.
rem Pass arguments through, e.g.:
rem   install-meeting-copilot.cmd -Variant lite
rem   install-meeting-copilot.cmd -InstallDir "D:\Apps\MeetingCopilot"
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-meeting-copilot.ps1" %*
set "code=%ERRORLEVEL%"
echo.
if not "%code%"=="0" echo Installer exited with code %code%.
pause
exit /b %code%
