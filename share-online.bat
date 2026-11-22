@echo off
cd /d "%~dp0"
title WBHS Circulars - Public Share Link
echo ============================================================
echo   WBHS Circulars & Comparison Facts - Public Share Link
echo ============================================================
echo.
echo [1/2] Starting local web server on port 3000...
start "WBHS Web Server" cmd /c "npm run web"
timeout /t 4 >nul

echo.
echo [2/2] Generating instant, secure public HTTPS link...
echo Anyone in the world can open this link on their phone or PC!
echo No installation or login required for the recipient.
echo.
echo ------------------------------------------------------------
echo Copy the link starting with https://....trycloudflare.com
echo and send it to your colleague.
echo (Keep this window open while sharing. Close it to stop.)
echo ------------------------------------------------------------
echo.
npx --yes cloudflared tunnel --url http://localhost:3000
pause
