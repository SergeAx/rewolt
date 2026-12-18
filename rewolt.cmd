@echo off
cd /d "%~dp0"
if not defined PORT set PORT=8080
start "" /b cmd /c "ping -n 2 127.0.0.1 >nul & start http://localhost:%PORT%"
bun serve.ts || pause
