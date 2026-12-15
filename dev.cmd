@echo off
setlocal
cd /d "%~dp0"
title AWH Development
call npm run dev
if errorlevel 1 pause
