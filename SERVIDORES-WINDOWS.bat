@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
rem Node en zip (portable): usa la carpeta de Node junto a este .bat si existe.
if exist "%~dp0node\node.exe" set "PATH=%~dp0node;%PATH%"
if exist "%~dp0nodejs\node.exe" set "PATH=%~dp0nodejs;%PATH%"
for /d %%D in ("%~dp0node-v*-win-x64") do if exist "%%D\node.exe" set "PATH=%%D;%PATH%"
set "EULA_TOOL=%CD%\scripts\eula-tool.js"
title IES Craft - Servidores Minecraft

:menu
cls
echo ============================================
echo  IES CRAFT - BACKENDS MINECRAFT
echo ============================================
echo  1. Preparar Paper 1.12.2 (recomendado)
echo  2. Preparar Paper 1.8.8 (EXPERIMENTAL)
echo  3. Copiar plugins a Paper 1.12.2
echo  4. Copiar plugins a Paper 1.8.8
echo  5. Iniciar Supervivencia 1.12.2
echo  6. Iniciar Supervivencia 1.8.8 (pruebas)
echo  7. Verificar hashes de instalaciones
echo  8. Abrir carpetas para plugins
echo  9. Iniciar solamente el portal web
echo  10. Preparar servidor 26.2 (instalar cliente y Paper si faltan)
echo  11. Activar EULA en mundos 1.12.2 (con confirmacion)
echo  12. Activar EULA en mundos 1.8.8 (con confirmacion)
echo  13. Iniciar servidor 26.2 (Paper 26.2, Java 25)
echo  14. Iniciar puente 26.2 (dejar abierto en su ventana)
echo  15. Descargar todas las versiones extra del cliente (1.5.2, 1.12.2 y WASM-GC)
echo  16. Instalar servidor Bedrock LAN (BDS) para la Bedrock en red local
echo  0. Salir
echo.
echo No ejecutes 1.12.2 y 1.8.8 a la vez: comparten el puerto 8082.
echo La instalacion no arranca Java. La EULA solo se activa con confirmacion expresa.
set "OP="
set /p "OP=Elige una opcion: "
if "%OP%"=="1" goto prep1122
if "%OP%"=="2" goto prep188
if "%OP%"=="3" goto plugins1122
if "%OP%"=="4" goto plugins188
if "%OP%"=="5" goto start1122
if "%OP%"=="6" goto start188
if "%OP%"=="7" goto verify
if "%OP%"=="8" goto pluginfolders
if "%OP%"=="9" goto portal
if "%OP%"=="10" goto prep262
if "%OP%"=="11" goto eula1122
if "%OP%"=="12" goto eula188
if "%OP%"=="13" goto start262
if "%OP%"=="14" goto bridge262
if "%OP%"=="15" goto clientesextra
if "%OP%"=="16" goto bds
if "%OP%"=="0" exit /b 0
goto invalid

:prep1122
call node scripts\server-setup.js --profile paper1122
pause
goto menu

:prep188
call node scripts\server-setup.js --profile paper188
pause
goto menu

:plugins1122
call node scripts\server-setup.js --profile paper1122 --plugins-only
pause
goto menu

:plugins188
call node scripts\server-setup.js --profile paper188 --plugins-only
pause
goto menu

:start1122
call :askprofile paper1122
if errorlevel 1 (
  echo Inicio cancelado. Revisa el mensaje anterior.
  pause
  goto menu
)
call :startall paper1122
pause
goto menu

:start188
echo ADVERTENCIA: el perfil 1.8.8 es experimental y no esta validado para produccion.
call :askprofile paper188
if errorlevel 1 (
  echo Inicio cancelado. Revisa el mensaje anterior.
  pause
  goto menu
)
call :startall paper188
pause
goto menu

:eula1122
call :askprofile paper1122
if errorlevel 1 (
  echo Activación cancelada o no completada. Revisa el mensaje anterior.
) else (
  echo Proceso de EULA finalizado. No se ha iniciado ningún servidor.
)
pause
goto menu

:eula188
echo ADVERTENCIA: el perfil 1.8.8 es experimental y no esta validado para produccion.
call :askprofile paper188
if errorlevel 1 (
  echo Activación cancelada o no completada. Revisa el mensaje anterior.
) else (
  echo Proceso de EULA finalizado. No se ha iniciado ningún servidor.
)
pause
goto menu

:verify
call node scripts\server-setup.js --verify
pause
goto menu

:pluginfolders
start "" explorer.exe "%CD%\network\plugins"
goto menu

:portal
call INICIAR-WINDOWS.bat
goto menu

:start262
if not exist "server262\server.jar" (
  echo Falta server262\server.jar. Elige primero la opcion 10 para instalarlo.
  pause
  goto menu
)
if not defined IES_CRAFT_JAVA if exist "%CD%\java25\bin\java.exe" set "IES_CRAFT_JAVA=%CD%\java25\bin\java.exe"
if not defined IES_CRAFT_JAVA (
  for /d %%D in ("C:\Program Files\Eclipse Adoptium\jdk-25*-hotspot") do if exist "%%D\bin\java.exe" set "IES_CRAFT_JAVA=%%D\bin\java.exe"
)
echo Iniciando Paper 26.2 en su propia ventana. Java 25: se usa el portable de la carpeta java25 si esta presente; si no, tu JDK 25 (IES_CRAFT_JAVA).
echo En el juego, pestana 26.2, se anade como ws://IP-del-PC:8081 cuando el puente este abierto (opcion 14).
start "IES Craft - Paper 26.2" /D "%CD%\server262" cmd /k start.bat
pause
goto menu

:bridge262
if not exist "bridge262\bridge.js" (
  echo Falta bridge262\bridge.js en esta carpeta.
  pause
  goto menu
)
echo Iniciando el puente 26.2 en su propia ventana. Dejalo abierto mientras se juegue.
start "IES Craft - Puente 26.2" /D "%CD%\bridge262" cmd /k start-bridge.bat
pause
goto menu

:prep262
if exist "public\client\v262\index.html" goto haveclient262
echo Descargando el cliente 26.2, zeus, unos 57 MB...
call node scripts\download-client.js --variant v262
if errorlevel 1 (
  echo No se pudo descargar el cliente 26.2. Revisa tu conexion o el error de arriba y prueba de nuevo.
  pause
  goto menu
)
:haveclient262
if exist "public\client\v264\index.html" goto haveclient264
echo Descargando el cliente 26.4, zeus, unos 82 MB...
call node scripts\download-client.js --variant v264
if errorlevel 1 (
  echo No se pudo descargar el cliente 26.4. Revisa tu conexion o el error de arriba y prueba de nuevo.
  pause
  goto menu
)
:haveclient264
if exist "public\client\v263\index.html" goto haveclient263
echo Descargando el cliente 26.3, zeus, unos 80 MB...
call node scripts\download-client.js --variant v263
if errorlevel 1 (
  echo No se pudo descargar el cliente 26.3. Revisa tu conexion o el error de arriba y prueba de nuevo.
  pause
  goto menu
)
:haveclient263
if exist "server262\server.jar" goto havepaper262
echo Descargando Paper 26.2, build estable con hash verificado...
call node scripts\download-paper262.js
if errorlevel 1 (
  echo No se pudo descargar Paper 26.2. Revisa tu conexion y prueba de nuevo.
  pause
  goto menu
)
:havepaper262
echo Cliente 26.2 y Paper 26.2 instalados (dentro de esta carpeta del proyecto, no en Windows):
echo   - Cliente zeus: public\client\v262\index.html
echo   - Cliente zeus 26.4: public\client\v264\index.html
echo   - Cliente zeus 26.3: public\client\v263\index.html
echo   - Paper 26.2:   server262\server.jar
echo Arranca el servidor con la opcion 13 y el puente con la 14.
pause
goto menu


:bds
echo Descargando el servidor Bedrock oficial (BDS) en bedrock-server\ ...
call node scripts\download-bds.js
if errorlevel 1 (
  echo No se pudo descargar el BDS. Revisa tu conexion o el error de arriba y prueba de nuevo.
  pause
  goto menu
)
echo BDS instalado: arrancalo con bedrock-server\bedrock_server.exe (deja su ventana abierta)
echo y permite el puerto UDP 19132 en el firewall de Windows si lo pregunta.
echo En el juego (Bedrock): Multijugador - Anadir servidor - IP de este PC y puerto 19132.
pause
goto menu

:clientesextra
echo Descargando las versiones extra del cliente, una por una...
echo La 1.8.8, la quenq-server y la 26.2 ya vienen con el paquete; estas son las demas (la 26.3 y la 26.4 incluidas).
call node scripts\download-client.js --variant v152
if errorlevel 1 goto clientesextraerror
call node scripts\download-client.js --variant v1122
if errorlevel 1 goto clientesextraerror
call node scripts\download-client.js --variant v1122w
if errorlevel 1 goto clientesextraerror
call node scripts\download-client.js --variant v188w
if errorlevel 1 goto clientesextraerror
call node scripts\download-client.js --variant v264
if errorlevel 1 goto clientesextraerror
call node scripts\download-client.js --variant v263
if errorlevel 1 goto clientesextraerror
call node scripts\download-client.js --variant vbedrock
if errorlevel 1 goto clientesextraerror
echo Versiones extra instaladas. Reinicia el portal para que salgan en el selector de versiones.
pause
goto menu
:clientesextraerror
echo Alguna version no se pudo descargar. Revisa tu conexion o el error de arriba y prueba de nuevo.
pause
goto menu

:askprofile
set "PROFILE=%~1"
set "PENDING=0"
echo.
echo Comprobando la EULA de los mundos instalados en %PROFILE%...
call :checkinstance "%PROFILE%" "supervivencia"
if errorlevel 1 exit /b 1
if "%PENDING%"=="0" (
  echo No hay mundos pendientes: no existen instalaciones o ya tienen eula=true.
  exit /b 0
)
echo.
echo Debes leer la EULA antes de continuar: https://www.minecraft.net/en-us/eula
echo Se activaran unicamente los mundos pendientes listados arriba.
echo Si cancelas, no se modificara ningun eula.txt.
set "EULA_RESPONSE="
set /p "EULA_RESPONSE=Escribe SI ACEPTO LA EULA para activar los mundos listados (Enter cancela): "
if not "%EULA_RESPONSE%"=="SI ACEPTO LA EULA" (
  echo Operacion cancelada. Ningun eula.txt se ha modificado.
  exit /b 1
)
call :acceptinstance "%PROFILE%" "supervivencia"
if errorlevel 1 exit /b 1
exit /b 0

:checkinstance
set "CHECK_FILE=network\instances\%~1\%~2\eula.txt"
if not exist "%CHECK_FILE%" exit /b 0
node "%EULA_TOOL%" is-true "%CHECK_FILE%" >nul 2>nul
if not errorlevel 1 exit /b 0
node "%EULA_TOOL%" is-false "%CHECK_FILE%" >nul 2>nul
if errorlevel 1 (
  echo El archivo no contiene una EULA reconocible: %CHECK_FILE%
  echo Debe tener una linea eula=false o eula=true. Guarda como UTF-8 o revisa scripts\eula-tool.js.
  exit /b 1
)
set "PENDING=1"
echo - %~2: %CHECK_FILE%
exit /b 0

:acceptinstance
set "ACCEPT_FILE=network\instances\%~1\%~2\eula.txt"
if not exist "%ACCEPT_FILE%" exit /b 0
node "%EULA_TOOL%" is-true "%ACCEPT_FILE%" >nul 2>nul
if not errorlevel 1 exit /b 0
node "%EULA_TOOL%" is-false "%ACCEPT_FILE%" >nul 2>nul
if errorlevel 1 exit /b 1
copy /y "%ACCEPT_FILE%" "%ACCEPT_FILE%.before-acceptance" >nul
if errorlevel 1 (
  echo No se pudo guardar la copia de seguridad de %ACCEPT_FILE%.
  exit /b 1
)
(
  echo # Activación confirmada expresamente desde SERVIDORES-WINDOWS.bat. Copia anterior: eula.txt.before-acceptance
  echo eula=true
) > "%ACCEPT_FILE%.new"
if errorlevel 1 (
  echo No se pudo preparar %ACCEPT_FILE%.
  exit /b 1
)
move /y "%ACCEPT_FILE%.new" "%ACCEPT_FILE%" >nul
if errorlevel 1 (
  echo No se pudo guardar %ACCEPT_FILE%.
  exit /b 1
)
echo EULA activada para %~2. Copia anterior: %ACCEPT_FILE%.before-acceptance
exit /b 0

:startall
set "PROFILE=%~1"
set "FOUND=0"
for %%N in (supervivencia) do (
  if exist "network\instances\%PROFILE%\%%N\start.bat" (
    start "IES Craft %PROFILE% %%N" /D "%CD%\network\instances\%PROFILE%\%%N" cmd /k start.bat
    set "FOUND=1"
  ) else (
    echo Falta network\instances\%PROFILE%\%%N. Prepara ese perfil primero.
  )
)
if "%FOUND%"=="0" echo No se ha iniciado ningun backend.
exit /b 0

:invalid
echo Opcion no valida.
pause
goto menu
