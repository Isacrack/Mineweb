@echo off
setlocal
cd /d "%~dp0"
title Quenq-server - Servidores Minecraft

:Menu
cls
echo ============================================================
echo  Quenq-server - Servidores Minecraft
echo ============================================================
echo  1  Preparar backends Paper 1.12.2  - recomendado
echo  2  Preparar backends Paper 1.8.8   - experimental
echo  3  Copiar plugins a instancias 1.12.2
echo  4  Copiar plugins a instancias 1.8.8
echo  5  Iniciar backends 1.12.2         - no usar junto con 6
echo  6  Iniciar backends 1.8.8          - no usar junto con 5
echo  7  Verificar hashes de artefactos
echo  8  Abrir carpeta de plugins
echo  9  Iniciar solo el portal web
echo 11  Aceptar la EULA en mundos 1.12.2 - automatica, 1 clic
echo 12  Aceptar la EULA en mundos 1.8.8  - automatica, 1 clic
echo  0  Salir
echo ============================================================
set /p OPCION=Elige una opcion:

if "%OPCION%"=="1" goto Prep1122
if "%OPCION%"=="2" goto Prep188
if "%OPCION%"=="3" goto Plugins1122
if "%OPCION%"=="4" goto Plugins188
if "%OPCION%"=="5" goto Start1122
if "%OPCION%"=="6" goto Start188
if "%OPCION%"=="7" goto Verify
if "%OPCION%"=="8" goto OpenPlugins
if "%OPCION%"=="9" goto PortalOnly
if "%OPCION%"=="11" goto Eula1122
if "%OPCION%"=="12" goto Eula188
if "%OPCION%"=="0" goto Salir
echo Opcion no valida.
pause
goto Menu

:Prep1122
echo Preparando perfil Paper 1.12.2... no se arranca Java; la EULA se acepta sola.
node scripts\server-setup.js prepare paper1122
goto PausaMenu

:Prep188
echo Preparando perfil Paper 1.8.8... no se arranca Java; la EULA se acepta sola.
node scripts\server-setup.js prepare paper188
goto PausaMenu

:Plugins1122
echo Pega la ruta de la carpeta que contiene tus JARs de servidor:
set /p SRC=Ruta carpeta de plugins:
if "%SRC%"=="" goto PausaMenu
node scripts\server-setup.js plugins paper1122 "%SRC%" all
goto PausaMenu

:Plugins188
echo Pega la ruta de la carpeta que contiene tus JARs de servidor:
set /p SRC=Ruta carpeta de plugins:
if "%SRC%"=="" goto PausaMenu
node scripts\server-setup.js plugins paper188 "%SRC%" all
goto PausaMenu

:Start1122
echo Abriendo Lobby, Supervivencia y Creativa 1.12.2 en ventanas separadas...
echo La EULA se acepta sola al arrancar salvo modo manual; revisa cada ventana.
start "Quenq Lobby 1.12.2" "%~dp0network\instances\paper1122\lobby\start.bat"
start "Quenq Supervivencia 1.12.2" "%~dp0network\instances\paper1122\supervivencia\start.bat"
start "Quenq Creativa 1.12.2" "%~dp0network\instances\paper1122\creativa\start.bat"
goto PausaMenu

:Start188
echo Abriendo Lobby, Supervivencia y Creativa 1.8.8 en ventanas separadas...
echo La EULA se acepta sola al arrancar salvo modo manual; revisa cada ventana.
start "Quenq Lobby 1.8.8" "%~dp0network\instances\paper188\lobby\start.bat"
start "Quenq Supervivencia 1.8.8" "%~dp0network\instances\paper188\supervivencia\start.bat"
start "Quenq Creativa 1.8.8" "%~dp0network\instances\paper188\creativa\start.bat"
goto PausaMenu

:Verify
echo Verificando hashes conocidos...
node scripts\server-setup.js verify paper1122
node scripts\server-setup.js verify paper188
goto PausaMenu

:OpenPlugins
echo Abriendo carpetas de plugins...
start explorer "%~dp0network\plugins\Paper-1.12.2"
start explorer "%~dp0network\plugins\Paper-1.8.8"
goto PausaMenu

:PortalOnly
call "%~dp0INICIAR-WINDOWS.bat"
goto Menu

:Eula1122
echo Aceptando la EULA automaticamente en los mundos 1.12.2...
echo La persona responsable debe haber leido: https://aka.ms/MinecraftEULA
for %%S in (lobby supervivencia creativa) do node scripts\eula-tool.js ensure --profile paper1122 --server %%S
goto PausaMenu

:Eula188
echo Aceptando la EULA automaticamente en los mundos 1.8.8...
echo La persona responsable debe haber leido: https://aka.ms/MinecraftEULA
for %%S in (lobby supervivencia creativa) do node scripts\eula-tool.js ensure --profile paper188 --server %%S
goto PausaMenu

:PausaMenu
echo.
pause
goto Menu

:Salir
exit /b 0
