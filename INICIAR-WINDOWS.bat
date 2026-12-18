@echo off
setlocal
cd /d "%~dp0"
title Quenq-server - Portal

if "%HOST%"=="" set HOST=127.0.0.1
if "%PORT%"=="" set PORT=3000

where node >nul 2>nul
if errorlevel 1 (
  echo No se encuentra Node.js. Instala Node 20 o superior desde https://nodejs.org/
  pause
  exit /b 1
)

if not exist "node_modules\ws\package.json" (
  echo Instalando dependencias la primera vez...
  call npm ci
  if errorlevel 1 (
    echo Fallo al instalar dependencias. Revisa tu conexion e intentalo de nuevo.
    pause
    exit /b 1
  )
)

echo.
echo Abre en tu navegador: http://%HOST%:%PORT%/
echo Jugar:                   http://%HOST%:%PORT%/play
echo Cierra esta ventana o pulsa Ctrl+C para detener el portal.
echo.
call npm start
pause
