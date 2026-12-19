@echo off
REM Servidor Paper 26.2 (LAN, modo offline) para el puente bridge262. Necesita Java 25 o superior.
REM En este PC el Java 25 de Adoptium esta en:
REM   C:\Program Files\Eclipse Adoptium\jdk-25.0.5.10002-hotspot\bin\java.exe
REM Se usa con la variable IES_CRAFT_JAVA de esta misma ventana (ver LEEME).
setlocal
cd /d "%~dp0"
if not exist server.jar (
  echo Falta server.jar en esta carpeta.
  echo Descargalo desde la raiz del repo con: npm run server262:download
  echo O a mano desde https://papermc.io/downloads/paper ^(version 26.2^) guardado como server.jar.
  pause
  exit /b 1
)
if not exist server.properties if exist server.properties.example copy /y server.properties.example server.properties >nul
set "JAVA_EXE=java"
if defined IES_CRAFT_JAVA set "JAVA_EXE=%IES_CRAFT_JAVA%"
if not defined IES_CRAFT_JAVA if defined JAVA_HOME set "JAVA_EXE=%JAVA_HOME%\bin\java.exe"
echo Usando Java: %JAVA_EXE%
"%JAVA_EXE%" -version
echo Si es la primera vez, Paper creara eula.txt y se detendra: pon eula=true y vuelve a ejecutar.
"%JAVA_EXE%" -Xms512M -Xmx2048M -jar server.jar nogui
pause
