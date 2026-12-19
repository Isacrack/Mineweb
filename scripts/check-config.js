import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../src/config.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = process.env.CONFIG_PATH || path.join(root, 'config', 'servers.json');
try {
  const config = loadConfig(file);
  console.log(`Configuración válida: ${config.school.name}`);
  console.log(`Modo configuración: ${config.school.setupMode ? 'sí' : 'no'} · Voz: ${config.client.allowVoice ? 'sí' : 'no'}`);
  for (const server of config.servers) {
    console.log(`- ${server.id}: ${server.enabled ? 'activa' : 'desactivada'} · ${server.publicPath} → ${server.upstream}`);
  }
} catch (error) {
  console.error(`Configuración no válida: ${error.message}`);
  process.exitCode = 1;
}
