@echo off
setlocal
set "APP_DIR=%~dp0.."
"%APP_DIR%\Converter.exe" --cli %*
exit /b %ERRORLEVEL%
