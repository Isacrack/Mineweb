@echo off
REM Puente 26.2: WebSocket ws://0.0.0.0:8081 hacia Paper 26.2 en 127.0.0.1:25565 (protocolo 776).
REM Escucha en toda la red local (LAN). La pagina de configuracion solo se puede
REM guardar desde este PC (loopback); los jugadores solo usan el puerto del juego.
setlocal
cd /d "%~dp0"
rem Node en zip (portable): usa la carpeta de Node junto al proyecto si existe.
if exist "%~dp0..\node\node.exe" set "PATH=%~dp0..\node;%PATH%"
if exist "%~dp0..\nodejs\node.exe" set "PATH=%~dp0..\nodejs;%PATH%"
for /d %%D in ("%~dp0..\node-v*-win-x64") do if exist "%%D\node.exe" set "PATH=%%D;%PATH%"
where node >nul 2>nul
if errorlevel 1 (
  echo No se encontro Node.js. Instala Node LTS desde https://nodejs.org y vuelve a intentarlo.
  pause
  exit /b 1
)
set "BIND_HOST=0.0.0.0"
set "WS_PORT=8081"
set "MC_HOST=127.0.0.1"
set "MC_PORT=25565"
set "MC_PROTOCOL=776"
echo Iniciando el puente 26.2: ws 8081 hacia 127.0.0.1:25565 (protocolo 776)...
echo Jugadores en la misma red: pestana 26.2, Multijugador, anadir servidor ws://IP-DE-ESTE-PC:8081
node bridge.js %*
pause
