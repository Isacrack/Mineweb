@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
rem Node en zip (portable): usa la carpeta de Node junto a este .bat si existe.
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"
if exist "%~dp0nodejs\node.exe" set "PATH=%~dp0nodejs;%PATH%"
for /d %%D in ("%~dp0node-v*-win-x64") do if exist "%%D\node.exe" set "PATH=%%D;%PATH%"
title IES Craft - Portal

where node >nul 2>nul
if errorlevel 1 goto nonode
where npm >nul 2>nul
if errorlevel 1 goto nonode
node -e "if (Number(process.versions.node.split('.')[0]) < 20) process.exit(1)"
if errorlevel 1 goto nonode

if not exist "node_modules\express\package.json" goto install
if not exist "node_modules\adm-zip\package.json" goto install
goto check

:install
echo Instalando dependencias con npm ci. Se necesita acceso a npm o una caché local.
call npm ci
if errorlevel 1 goto npmerror

:check
call npm run check
if errorlevel 1 goto checkerror
if not defined HOST set "HOST=0.0.0.0"
echo.
echo Abre http://localhost:3000 cuando aparezca el mensaje de disponibilidad.
echo En tu red, otros dispositivos pueden entrar con la direccion 192.168.x.x:3000 que imprima el servidor (si Windows Firewall permite a Node).
echo Deja esta ventana abierta. Pulsa Ctrl+C para detener el portal.
call npm start
set "CODE=%ERRORLEVEL%"
echo El portal se ha detenido (codigo %CODE%).
pause
exit /b %CODE%

:nonode
echo Se necesita Node.js 20 o superior. Instala Node.js LTS y vuelve a abrir esta ventana.
echo https://nodejs.org/
pause
exit /b 1

:npmerror
echo npm ci no ha terminado correctamente. Revisa la conexion/proxy autorizado.
echo Puedes probar npm install y despues npm start. No se ha arrancado el portal.
pause
exit /b 1

:checkerror
echo La configuracion no es valida. Revisa el mensaje anterior y config/servers.json.
pause
exit /b 1
