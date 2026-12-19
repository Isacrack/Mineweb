# Despliegue en el instituto

## Arquitectura

```text
Chromebook / navegador
        │ HTTPS + WSS (puerto 443)
        ▼
Nginx del centro
        │ HTTP + WebSocket
        ▼
Portal Node.js :3000  ─── sirve web, cliente y API
        │
        ├── /gateway/lobby         → ws://127.0.0.1:8081
        ├── /gateway/supervivencia → ws://127.0.0.1:8082
        └── /gateway/creativa      → ws://127.0.0.1:8083
                                      │
                                      ▼
                         Paper + EaglerXServer (privado)
```

Node **no traduce el protocolo Minecraft**: reenvía WebSocket a destinos fijos. La traducción la realiza EaglerXServer en cada backend.

## 1. Preparar el servidor

Usa una máquina Linux administrada por el centro, con Node.js 20+, Nginx, certificado TLS y recursos suficientes para los backends. Como punto de partida para pruebas, reserva 4 GB de RAM para tres instancias pequeñas; para un grupo grande, dimensiona y mide antes de ampliar.

```bash
sudo mkdir -p /opt/ies-craft
sudo cp -a ies-craft/. /opt/ies-craft/
cd /opt/ies-craft
npm ci --omit=dev
cp .env.example .env
npm run check
```

Edita `.env`:

```dotenv
PORT=3000
HOST=127.0.0.1
NODE_ENV=production
PUBLIC_BASE_URL=https://play.tu-instituto.es
TRUST_PROXY=1
ALLOW_NULL_ORIGIN=false
```

`HOST=127.0.0.1` hace que solo Nginx pueda acceder al portal. Si Node y Nginx están en máquinas distintas, usa una red privada y un cortafuegos en lugar de exponer el puerto.

## 2. Configurar Nginx

Copia `deploy/nginx.conf` a la configuración de Nginx, sustituye `play.tu-instituto.es` y las rutas del certificado. El archivo contiene el `map` y los dos `server`; añádelo en el contexto `http` correspondiente de tu distribución.

Comprueba y recarga:

```bash
sudo nginx -t
sudo systemctl reload nginx
```

Nginx conserva la cabecera `Origin`, envía `X-Forwarded-Host` y `X-Forwarded-Proto`, y mantiene abiertas las conexiones WebSocket. No añadas otro proxy público delante sin revisar esas cabeceras.

**Control de acceso:** el archivo incluye ejemplos comentados de `allow`/`deny`. Sustitúyelos por las redes reales del centro o utiliza VPN/SSO. No copies rangos de ejemplo sin revisarlos.

## 3. Servicio systemd

Verifica la ruta de Node con `command -v node` y ajusta `ExecStart` si no es `/usr/bin/node`. Crea un usuario sin privilegios para el servicio, revisa `deploy/ies-craft.service` y instálalo:

```bash
sudo cp deploy/ies-craft.service /etc/systemd/system/ies-craft.service
sudo systemctl daemon-reload
sudo systemctl enable --now ies-craft
sudo systemctl status ies-craft
```

Logs:

```bash
sudo journalctl -u ies-craft -f
```

## 4. Activar los backends

Sigue [`../network/README.md`](../network/README.md). Comprueba primero que `/api/status` marca `reachable`; después prueba de verdad inicio de sesión, movimiento, inventario, chat y desconexión desde un Chromebook.

`reachable` significa que el puerto TCP acepta conexiones. **No garantiza que Paper, la autenticación o el mundo estén listos.**

Cuando todo funcione:

1. Pon `school.setupMode` en `false` en `config/servers.json`.
2. Ejecuta `npm run check`.
3. Reinicia `ies-craft`.
4. Prueba el botón «Conectar» de cada tarjeta.

## 5. Cortafuegos y acceso

- Expón únicamente `443/tcp` si el servicio es público.
- No expongas `3000`, `8081`, `8082`, `8083` ni el puerto de Paper a Internet.
- Si solo se usa dentro del centro, limita el acceso a las VLAN y horarios autorizados.
- No uses `ALLOW_NULL_ORIGIN=true` en producción.
- `ENABLE_FRAME_PROTECTION=true` añade `X-Frame-Options: SAMEORIGIN`; actívalo solo si el portal no debe ser incrustado por otra plataforma.

## 6. Operación

- Revisa actualizaciones de Node, Nginx, Paper, ViaVersion y EaglerXServer en una ventana de mantenimiento.
- Haz copias cifradas de mundos, configuraciones y bases de datos de autenticación; prueba las restauraciones.
- Conserva solo los logs necesarios y define su plazo de borrado según la política de protección de datos del centro.
- Desactiva una red cambiando su `enabled` a `false`; el gateway rechazará nuevas conexiones.
- Para cambiar límites, revisa `gateway.maxConnections` y `maxConnectionsPerIp` según la capacidad real medida.
