Cliente ORIGINAL de EaglercraftX 1.8.8 (el mismo que usa Quenq)
================================================================

Este repositorio NO incluye el cliente (licencias y tamaño del HTML).
Se descarga una sola vez en el PC/servidor, desde el CDN oficial, y
queda fuera de git en esta misma carpeta. En /play se detecta solo.

OPCIÓN MÁS FÁCIL: EL ZIP QUE YA VIENE EN ESTE REPO
Si en la raíz del proyecto está 1.8.8-b22437bf.zip (el ZIP oficial de la
variante JS, subido por el operador), no hace falta descargar nada:
  npm run download:client:local
Equivale a: npm run download:client -- --url ./1.8.8-b22437bf.zip --variant js
El script verifica su SHA-256 (b22437bf55e714ee05035afe052d867b65451fa8b5e84385364e37d7bffb6cf5)
y deja el juego en public/client/js/index.html (pestaña JS de /play).

DESCARGA AUTOMÁTICA (CDN oficial de eaglercraft.com):

  npm run download:client:wasm   # EaglercraftX 1.8.8 WASM-GC (alto rendimiento, como Quenq)
  npm run download:client:js     # EaglercraftX 1.8.8 JS (compatibilidad, equipos antiguos)
  npm run download:client:v262   # Eaglercraft 26.2 (zeus), en solitario

SOBRE EL 26.2 (zeus):
- Es la pestaña «26.2» de /play: mundo EN SOLITARIO en el navegador.
  NO entra en los mundos de este portal: EaglerXServer admite clientes
  1.5.2, 1.8 y 1.12.2, no 26.2. Para Lobby/Supervivencia/Creativa usa
  las pestañas WASM-GC o JS (1.8.8).
- Su ZIP oficial pesa ~57 MB: GitHub no deja subirlo por la web
  (límite de 25 MB) y no debe ir en el repo. Por eso se descarga con
  el comando de arriba en cada PC/servidor, como los demás clientes.
  Si lo tienes en disco: --url ./eaglercraft-26.2-fc4acefb.zip --variant v262

Equivalente: npm run download:client -- --preset wasm   (o --preset js)

El script verifica la descarga, extrae el único HTML del ZIP oficial y
lo deja en:
  public/client/wasm/index.html   (vista WASM-GC, pestaña por defecto)
  public/client/js/index.html     (vista JS, pestaña de compatibilidad)

Imprime el SHA-256 obtenido. Los nombres de objeto del CDN rotan entre
versiones, así que el script NO fija un hash: guárdalo y en próximos
despliegues verifica con: --sha256 <HASH>. Un hash identifica los bytes;
no garantiza seguridad ni permisos. Descargas oficiales y alternativa
manual: https://eaglercraft.com/downloads

MANUAL (HTML suelto o tu propio ZIP de un único HTML):
  npm run download:client -- --url https://TU-ORIGEN.zip --sha256 <HASH>
o coloca el HTML a mano como public/client/index.html (modo legacy).

DESPUÉS: reinicia el portal (npm start). En /play, las pestañas
WASM-GC / JS cargan el cliente original de cada carpeta.

CONECTAR A UN MUNDO (dentro del juego):
En el menú multijugador del cliente, añade la dirección del gateway:
  wss://TU-DOMINIO/ws/lobby          (o ws://IP:3000/ws/lobby en red local)
  wss://TU-DOMINIO/ws/supervivencia
  wss://TU-DOMINIO/ws/creativa
Los navegadores exigen wss:// si el portal se abre por HTTPS. Nunca
pongas las direcciones internas de los backends (127.0.0.1:8081-8083):
solo existen dentro del servidor y el gateway las traduce.

NOTAS:
- /client/ se sirve con una CSP especial que EaglercraftX necesita
  (eval, WASM, workers, blob:). El resto del portal usa CSP estricta.
- En el móvil, la APK y Termux sirven el portal y la DEMO integrada;
  el cliente original se descarga aparte en el PC/servidor con Paper.
- Revisa las licencias de EaglercraftX/Minecraft antes de distribuir
  el cliente a terceros o fuera de tu centro.
