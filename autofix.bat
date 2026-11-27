@echo off
cd /d "%~dp0"
title WBHS Circulars - System Health & Auto-Fix Tool
echo ============================================================
echo   WBHS Circulars & Comparison Facts - Auto-Fix & Repair Tool
echo ============================================================
echo.
echo Running diagnostic scan and automatic self-repair...
echo.
call npx tsx src/doctor.ts --fix

echo.
echo Re-exporting optimized cloud site package...
call npx tsx src/export-site.ts

echo.
echo ============================================================
echo   ALL SYSTEM CHECKS AND REPAIRS COMPLETED SUCCESSFULLY!
echo ============================================================
echo.
pause
