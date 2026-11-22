@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"
title Connect GitHub and Deploy WBHS Circulars Web App

set "GIT_DIR=%LOCALAPPDATA%\Microsoft\WinGet\Packages\Git.MinGit_Microsoft.Winget.Source_8wekyb3d8bbwe\cmd"
set "GH_DIR=%LOCALAPPDATA%\Microsoft\WinGet\Packages\GitHub.cli_Microsoft.Winget.Source_8wekyb3d8bbwe\bin"
set "PATH=%GIT_DIR%;%GH_DIR%;%PATH%"

echo ============================================================
echo   WBHS Circulars - GitHub 1-Click Publisher & Auto-Updater
echo ============================================================
echo.

:: 1. Check GitHub Login Status
echo [Step 1/4] Checking GitHub account status...
gh auth status >nul 2>&1
if errorlevel 1 (
    echo.
    echo Please log in to your GitHub account.
    echo A browser window will open. Click 'Authorize' to connect.
    echo.
    gh auth login --web -h github.com -p https --skip-ssh-key
    if errorlevel 1 (
        echo [ERROR] GitHub login was not completed. Please try again.
        pause
        exit /b 1
    )
) else (
    echo [OK] Already authenticated with GitHub!
)

:: 2. Get current GitHub username
for /f "tokens=*" %%i in ('gh api user --jq .login 2^>nul') do set "GH_USER=%%i"
if "%GH_USER%"=="" (
    echo [ERROR] Could not detect your GitHub username.
    pause
    exit /b 1
)
echo Logged in as GitHub user: %GH_USER%

:: 3. Create or Link Remote Repository
echo.
echo [Step 2/4] Setting up repository 'wbhs-circulars' on your GitHub...
git remote get-url origin >nul 2>&1
if errorlevel 1 (
    gh repo create wbhs-circulars --public --source=. --remote=origin --push
    if errorlevel 1 (
        echo Trying to push to existing repository...
        git remote add origin "https://github.com/%GH_USER%/wbhs-circulars.git" 2>nul
        git push -u origin main
    )
) else (
    echo Remote already configured. Pushing latest changes...
    git push -u origin main
)

:: 4. Enable GitHub Pages with GitHub Actions
echo.
echo [Step 3/4] Enabling GitHub Pages for zero-server cloud hosting...
gh api -X POST "repos/%GH_USER%/wbhs-circulars/pages" -f build_type=workflow >nul 2>&1
if errorlevel 1 (
    gh api -X PUT "repos/%GH_USER%/wbhs-circulars/pages" -f build_type=workflow >nul 2>&1
)

:: 5. Success summary
set "PAGES_URL=https://%GH_USER%.github.io/wbhs-circulars/"
set "REPO_URL=https://github.com/%GH_USER%/wbhs-circulars"

echo.
echo ============================================================
echo   SUCCESS! YOUR PROJECT IS NOW PUBLISHED TO GITHUB!
echo ============================================================
echo.
echo 🌐 Your Live Web App Link (Send this to anyone):
echo    %PAGES_URL%
echo.
echo 📂 Your GitHub Repository:
echo    %REPO_URL%
echo.
echo 🔄 Auto-Sync Status:
echo    GitHub Actions will now automatically crawl the WBHS portal
echo    every 6 hours, extract comparison facts, and update your site
echo    even when your PC is turned off!
echo ============================================================
echo.
echo Opening your GitHub repository in your browser...
start "" "%REPO_URL%"
echo.
pause
