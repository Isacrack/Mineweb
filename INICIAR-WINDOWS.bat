@echo off
setlocal
cd /d "%~dp0"
title Quenq-server - Portal

rem Por defecto escucha en toda la red local (0.0.0.0): otros PC pueden entrar
rem con la IP que el servidor imprime al arrancar. Solo este PC: set HOST=127.0.0.1 antes de ejecutar.
if "%HOST%"=="" set HOST=0.0.0.0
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
echo Arrancando el servidor. En esta ventana veras tu IP para otros PC:
echo   la de la pagina, la de /play y la de cada servidor /ws/...
echo En este PC tambien funciona:      http://127.0.0.1:%PORT%/play
echo Si Windows pregunta por el firewall, permite Node.js en redes privadas.
echo Cierra esta ventana o pulsa Ctrl+C para detener el portal.
echo.
call npm start
pause
