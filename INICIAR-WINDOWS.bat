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

rem Que version quieres jugar: se prepara el cliente si falta y queda como
rem pestana por defecto en /play (el portal lo lee de QUENQ_DEFAULT_MODE).
echo.
echo Que version de Minecraft quieres jugar?
echo   1 - 1.8.8 WASM-GC/JS - los mundos del servidor, multijugador
echo   2 - 26.2 zeus          - en solitario en el navegador
echo   3 - Ninguna ahora      - solo abrir el portal
choice /c 123 /n /m "Elige 1, 2 o 3: "
set OPCION=%ERRORLEVEL%
if "%OPCION%"=="1" goto version188
if "%OPCION%"=="2" goto version262
echo Sin preparar cliente nuevo: se abrira lo que ya haya instalado, o la demo.
goto arrancar

:version188
set QUENQ_DEFAULT_MODE=wasm
if exist "public\client\wasm\index.html" goto arrancar
if exist "public\client\js\index.html" goto arrancar
echo Preparando el cliente 1.8.8...
if exist "1.8.8-b22437bf.zip" (
  call npm run download:client:local
) else (
  call npm run download:client:wasm
)
if errorlevel 1 echo Aviso: no se pudo descargar el cliente 1.8.8. Revisa tu conexion, se abrira lo que haya.
goto arrancar

:version262
set QUENQ_DEFAULT_MODE=v262
if exist "public\client\v262\index.html" goto arrancar
echo Bajando el cliente 26.2 zeus, unos 57 MB, solo la primera vez...
call npm run download:client:v262
if errorlevel 1 echo Aviso: no se pudo descargar el 26.2. Revisa tu conexion, se abrira lo que haya.
goto arrancar

:arrancar
echo.
echo Arrancando el servidor. En esta ventana veras tu IP para otros PC:
echo   la de la pagina, la de /play y la de cada servidor /ws/...
echo En este PC tambien funciona:      http://127.0.0.1:%PORT%/play
echo Si Windows pregunta por el firewall, permite Node.js en redes privadas.
echo Cierra esta ventana o pulsa Ctrl+C para detener el portal.
echo.
call npm start
pause
