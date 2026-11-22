@echo off
cd /d "%~dp0"
echo Starting WBHS Web Reader...
start http://localhost:3000
call npm run web
pause
