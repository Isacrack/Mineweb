# Componentes de terceros

## EaglercraftX 1.8.8

- Proyecto: Eaglercraft / EaglercraftX, creado por LAX1DUDE y colaboradores.
- Fuente enlazada desde la página oficial de descargas: https://eaglercraft.com/downloads
- Paquete utilizado: `1.8.8-b22437bf.zip` (variante JavaScript, no WASM-GC).
- URL del paquete: https://cdn.eaglercraft.net/objects/dl/1.8.8/1.8.8-b22437bf.zip
- SHA-256 verificado del ZIP: `b22437bf55e714ee05035afe052d867b65451fa8b5e84385364e37d7bffb6cf5`.
- Cambios realizados por este proyecto: sustitución del bloque `window.eaglercraftXOpts`, idioma del documento, título y textos del cargador. El motor y los recursos embebidos no se han recompilado.

El paquete autocontenido incluye recursos del juego. Antes de publicarlo o distribuirlo fuera del entorno autorizado del centro, el responsable del instituto debe revisar las condiciones aplicables de Mojang/Microsoft y de los autores de Eaglercraft. Este proyecto no concede licencias sobre esos recursos.

## EaglerXServer 1.1.1

- Proyecto y documentación: https://github.com/lax1dude/eaglerxserver/
- Release: https://github.com/lax1dude/eaglerxserver/releases/tag/v1.1.1
- Modrinth: https://modrinth.com/plugin/eaglercraftxserver
- SHA-256 del JAR verificado: `468cb07eb7ca466b21b439be75156d3d01579327f4c6dae5b67d471137a64208`.
- El artefacto obtenido de Modrinth para 1.1.1 y el de la plantilla/release tienen el mismo hash en las descargas comprobadas.

El ZIP no incorpora este JAR. `scripts/server-setup.js` lo descarga bajo demanda desde una URL fijada en `network/manifest.json` y verifica el hash. Modrinth indica licencia ARR; el administrador debe revisar las condiciones antes de redistribuirlo. EaglerXServer requiere Java 17 o superior.

## Plantilla Paper 1.12.2 y componentes

- Plantilla comunitaria enlazada por EaglerXServer: https://github.com/Eaglercraft-Templates/Eaglercraft-Server-Paper
- Commit fijado: `aa9feab237068076786f8b6268d537c83491ca3c`.
- Archivo fuente: https://github.com/Eaglercraft-Templates/Eaglercraft-Server-Paper/archive/aa9feab237068076786f8b6268d537c83491ca3c.zip
- SHA-256 del archivo completo descargado: `b56640639c5f6abb53143c9cefaf2ad7345422832bf8b29f8563dd5664bd96c1`.

El instalador extrae solo una lista allowlist de Paper, EaglerXServer, ViaVersion, ViaBackwards, ViaRewind, ViaRewind-Legacy-Support, AuthMe y su configuración. No copia ni ejecuta los `run.bat`/`run.sh` originales, que contenían aceptación automática de EULA. Los hashes individuales están en `network/manifest.json`.

Paper, ViaVersion y AuthMe pertenecen a sus respectivos proyectos:

- https://papermc.io/
- https://viaversion.com/
- https://github.com/AuthMe/AuthMeReloaded

No se afirma que sus licencias permitan toda redistribución. El instalador de descarga bajo demanda no sustituye la revisión de licencias del responsable del centro.

## EssentialsX 2.22.0, SkinsRestorer 15.12.6 y plugins de administración 1.12.2

- EssentialsX: https://github.com/EssentialsX/Essentials/releases/tag/2.22.0 — se descargan EssentialsX, EssentialsXChat y EssentialsXSpawn.
- SkinsRestorer: https://github.com/SkinsRestorer/SkinsRestorer/releases/tag/15.12.6 — se descarga `SkinsRestorer.jar` (plugin Bukkit; los artefactos Fabric/NeoForge de esa release no se usan).

El ZIP no incorpora estos JAR en git. El instalador los descarga bajo demanda desde las URL fijadas en `network/manifest.json` y verifica tamaño y SHA-256 en cada descarga. Para EssentialsX y SkinsRestorer el hash viene publicado por sus releases de GitHub. Para los siguientes, el SHA-256 se calculó sobre el archivo oficial al fijarlo en el manifiesto (descargado desde la URL fijada y verificado su `plugin.yml`); desde entonces el instalador lo exige igual:

- Multiverse-Core 2.5.0-b727: https://dev.bukkit.org/projects/multiverse-core/files/2428161/download — el archivo que el propio mantenedor enlaza para Minecraft 1.12.x (los Multiverse modernos exigen 1.13+). Licencia BSD-3-Clause.
- Vault 1.7.3-b131: https://github.com/MilkBowl/Vault/releases/download/1.7.3/Vault.jar — puente de permisos/economía (EssentialsX lo declara `softdepend`). Licencia LGPL-3.0 del repositorio.
- LuckPerms Bukkit 5.4.145: https://modrinth.com/plugin/luckperms/version/v5.4.145-bukkit — declara soporte para 1.12.2. Licencia MIT.
- WorldEdit Bukkit 6.1.9: https://modrinth.com/plugin/worldedit — última línea para 1.12.2 (7.2.x exige 1.13.2+); WorldGuard no tiene build para 1.12.2 y no se incluye. Licencia GPL-3.0.

Revisa las licencias de todos los proyectos y sus condiciones antes de redistribuirlos o usarlos en producción.

## Paper 1.8.8

- Metadatos oficiales: https://fill.papermc.io/v3/projects/paper/versions/1.8.8/builds
- Build fijado: 445, archivo `paper-1.8.8-445.jar`.
- SHA-256: `7ff6d2cec671ef0d95b3723b5c92890118fb882d73b7f8fa0a2cd31d97c55f86`.
- URL completa: la registrada en `network/manifest.json`.

El ZIP no incorpora el JAR. La descarga se verificó y el bootstrap llegó hasta el control de EULA con Java 21; esto no certifica el runtime completo ni la compatibilidad de plugins.

## Dependencia del instalador

`adm-zip` se usa para leer la plantilla ZIP en Node.js. Su licencia y aviso se instalan con el paquete npm en `node_modules/adm-zip`; el proyecto conserva `package-lock.json` para fijar la dependencia.

## EULA y avisos de marcas

Ningún lanzador generado activa la EULA de Minecraft sin confirmación expresa. En Windows se muestra https://www.minecraft.net/en-us/eula y se solicita la frase `SI ACEPTO LA EULA`; Enter u otra respuesta cancela sin modificar archivos. El administrador debe leer la EULA y decidir si corresponde aceptarla. Después de una confirmación se conserva `eula.txt.before-acceptance`.

Minecraft es una marca de Mojang AB/MS. Este portal es un proyecto educativo independiente y no está afiliado, respaldado ni patrocinado por Mojang o Microsoft. Eaglercraft y los demás componentes pertenecen a sus respectivos autores.

## Eaglercraft 26.2, 26.3 y 26.4 (zeus)

Clientes de la rama «zeus» (menú propio, sin relación con los Paper 1.8.8 del centro). Todavía no hay ZIP oficial de la 26.3 ni de la 26.4 en la web oficial de descargas, así que esas dos se instalan desde un HTML directo de un repositorio público fijado por commit, con su SHA-256 verificado por `scripts/download-client.js`:

- **26.2**: ZIP oficial enlazado desde https://eaglercraft.com/downloads (SHA-256 `fc4acefb…`, el del nombre oficial).
- **26.3**: espejo público `WestDakota13/Eaglercraft-26.3` en el commit `18830e2f6fd3364fad220b30cf41db3a25602c9b` (SHA-256 del HTML `6d3b6c34…`; el mismo hash apareció byte a byte en un segundo espejo independiente al fijarlo). Viene empaquetado en plano (EPK con gzip, sin el brotli `-br` de la 26.2/26.4).
- **26.4**: repositorio público `boingusling/eaglercraft-26.4` fijado por commit (SHA-256 del HTML `36d1b23d…`).

Los archivos versionados en git van «horneados» por este proyecto: español completo dentro del EPK (`scripts/patch-zeus-epk.py`, con las claves nuevas de cada versión ya traducidas en `lang-es/minecraft.json`), inyección de `buildZeusHtml` (packs, pasador de mundos, música externa, F4 y modo sin copyright) y, en el caso de la 26.3, adaptación al empaquetado plano. El motor y los recursos originales no se han recompilado. Antes de distribuirlos fuera del entorno autorizado del centro hay que revisar las condiciones aplicables de Mojang/Microsoft y de los autores de estos espejos; este proyecto no concede licencias sobre esos recursos.

## Traducciones antiguas (.lang) de la 1.12.2 y la 1.5.2

Los `es_es.lang`/`es_ES.lang` horneados en los EPK de la 1.12.2 (JS) y la 1.5.2 (`lang-es/v1122-es_es.lang`, `lang-es/v152-es_ES.lang`) se componen de: la traducción oficial de Mojang para esas versiones (en la 1.12.2, la misma copia del `es_es.lang` oficial aparece byte a byte en dos espejos públicos independientes, `JessePinkman27/eaglercraft-1.12.2` y `MascusJeoraly/LanguageUtils`; en la 1.5.2, el `es_ES.lang` que ya trae la 1.8.8 de este repositorio), rellenos puntuales desde `lang-es/minecraft.json` y las claves propias de EaglercraftX de cada build traducidas a mano por este proyecto. Las traducciones de Mojang pertenecen a Mojang/Microsoft; revísense las condiciones aplicables antes de distribuir fuera del entorno autorizado.
