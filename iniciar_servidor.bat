@echo off
title Sistema de Votaciones Scouts de Aragon
color 5f
echo ==============================================================
echo    Iniciando Servidor de Votacion Secreta Scouts de Aragon
echo ==============================================================
echo.
powershell -ExecutionPolicy Bypass -NoExit -File "%~dp0server.ps1"
pause
