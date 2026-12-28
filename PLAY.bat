@echo off
title Alpine Rally: Winter Dusk
cd /d "%~dp0"

echo Starting Alpine Rally: Winter Dusk on http://localhost:8123/ ...
echo Keep this window open while playing. Press Ctrl+C to stop the server.
echo.

where python >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8123/
  python -m http.server 8123
  goto :eof
)

where py >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8123/
  py -m http.server 8123
  goto :eof
)

echo ERROR: Python 3 was not found on this computer.
echo Please install Python 3 from https://www.python.org/downloads/
echo or open this folder in VS Code and click "Go Live" (Live Server extension).
pause
