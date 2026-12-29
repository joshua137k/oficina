@echo off
rem Opens Oficina in the browser. Needs Node.js 22 or newer.
where node >nul 2>nul || (echo Node.js is missing: install it from https://nodejs.org & pause & exit /b 1)
node "%~dp0programa\nucleo\nucleo.mjs"
pause
