@echo off
REM Servidor Paper 26.2 (LAN, modo offline) para el puente bridge262. Necesita Java 25 o superior.
REM Se usa la variable IES_CRAFT_JAVA de esta misma ventana si esta definida;
REM si no, el Java 25 portable del paquete (..\java25), si no JAVA_HOME,
REM y si tampoco, un JDK 25 de Adoptium si se encuentra.
setlocal
cd /d "%~dp0"
rem Node en zip (portable): se usa si existe junto al proyecto (para preguntar la EULA).
if exist "%~dp0..\node\node.exe" set "PATH=%~dp0..\node;%PATH%"
if exist "%~dp0..\nodejs\node.exe" set "PATH=%~dp0..\nodejs;%PATH%"
for /d %%D in ("%~dp0..\node-v*-win-x64") do if exist "%%D\node.exe" set "PATH=%%D;%PATH%"
if not exist server.jar (
  echo Falta server.jar en esta carpeta.
  echo Instala el servidor 26.2 con la opcion 10 de SERVIDORES-WINDOWS.bat o desde la raiz del repo con: npm run server262:download
  echo O a mano desde https://papermc.io/downloads/paper ^(version 26.2^) guardado como server.jar.
  pause
  exit /b 1
)
if not exist server.properties if exist server.properties.example copy /y server.properties.example server.properties >nul
if not defined IES_CRAFT_JAVA if not defined JAVA_HOME if not exist "%~dp0..\java25\bin\java.exe" (
  for /d %%D in ("C:\Program Files\Eclipse Adoptium\jdk-25*-hotspot") do if exist "%%D\bin\java.exe" set "IES_CRAFT_JAVA=%%D\bin\java.exe"
)
set "JAVA_EXE=java"
if defined IES_CRAFT_JAVA set "JAVA_EXE=%IES_CRAFT_JAVA%"
if not defined IES_CRAFT_JAVA if exist "%~dp0..\java25\bin\java.exe" set "JAVA_EXE=%~dp0..\java25\bin\java.exe"
if not defined IES_CRAFT_JAVA if not exist "%~dp0..\java25\bin\java.exe" if defined JAVA_HOME set "JAVA_EXE=%JAVA_HOME%\bin\java.exe"
echo Usando Java: %JAVA_EXE%
"%JAVA_EXE%" -version

:run
"%JAVA_EXE%" -Xms512M -Xmx2G -jar server.jar nogui

rem Si Paper se paro porque la EULA no esta aceptada, preguntar igual que en 1.12.2.
if not exist eula.txt goto fin
where node >nul 2>nul
if errorlevel 1 goto eula_manual
node "%~dp0..\scripts\eula-tool.js" is-true eula.txt >nul 2>nul
if not errorlevel 1 goto fin
echo.
echo Paper se ha detenido porque la EULA de Minecraft no esta aceptada (eula.txt, en esta carpeta).
echo Leela aqui: https://www.minecraft.net/en-us/eula y la politica de tu centro.
echo No se modificara eula.txt si cancelas o escribes otra cosa.
set "EULA_RESPONSE="
set /p "EULA_RESPONSE=Escribe SI ACEPTO LA EULA solo si la has leido y la aceptas para el servidor 26.2 (Enter cancela): "
if not "%EULA_RESPONSE%"=="SI ACEPTO LA EULA" goto fin
copy /y eula.txt eula.txt.before-acceptance >nul
(
  echo # Activacion confirmada expresamente desde server262\start.bat. Copia anterior: eula.txt.before-acceptance
  echo eula=true
) > eula.txt.new
move /y eula.txt.new eula.txt >nul
echo EULA activada. Arrancando el servidor 26.2...
goto run

:eula_manual
echo Falta aceptar la EULA y no se encontro Node para preguntar aqui.
echo Si la aceptas, edita eula.txt y cambia eula=false por eula=true, y ejecuta de nuevo.
goto fin

:fin
pause
