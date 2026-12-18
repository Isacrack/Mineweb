Cliente EaglercraftX (a decidir por el operador)
==============================================

Este repositorio NO incluye el cliente de Minecraft/EaglercraftX
(licencias y tamaño: ~decenas de MB en un solo HTML).

Para activar el modo multijugador real en el portal:

1. Consigue el cliente desde una fuente en la que confíes y calcula su SHA-256:
     sha256sum cliente.html        (Linux/macOS)
     Get-FileHash cliente.html     (Windows/PowerShell)
2. Colócalo aquí como   public/client/index.html
   o descárgalo así:
     npm run download:client -- --url https://TU-ORIGEN/cliente.html --sha256 <HASH>
3. Reinicia el portal (npm start). En /play se detectará solo.

Notas:
- El servidor sirve /client/ con una CSP especial que el cliente necesita
  (eval, WASM, workers, blob:). El resto del portal usa una CSP estricta.
- El cliente multijugador se conectará a las rutas públicas /ws/<servidor>
  a través del gateway (src/gateway.js). No pegues direcciones internas
  de backends en el cliente.
- Revisa las licencias de EaglercraftX/Minecraft antes de distribuir
  el cliente a terceros o fuera de tu centro.
