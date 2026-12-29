@echo off
chcp 65001 >nul
rem Downloads the tools that build for Windows and Android on this PC. Shows everything and asks first.
where node >nul 2>nul || (echo Node.js is missing: install it from https://nodejs.org ^& pause ^& exit /b 1)
node "%~dp0programa\compilador\aqui\instalar.mjs" --janela
