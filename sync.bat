@echo off
cd /d "%~dp0"
echo Starting WBHS Circulars Sync...
call npm run sync
pause
