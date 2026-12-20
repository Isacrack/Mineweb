// Renombra el zip del mod de idioma a "español (X.Y.Z).zip" usando la
// version que lleva dentro (metadata.json), para que el nombre del archivo
// siempre coincida con la version actual del paquete. Lo mismo vigila
// tests/espanol-pack.test.js (falla si no coinciden).
import { readdirSync, renameSync } from 'node:fs';
import AdmZip from 'adm-zip';

const dir = 'zeus-mods';
const actual = readdirSync(dir).find((n) => /^español \(.*\)\.zip$/.test(n));
if (!actual) {
  console.error(`No se encuentra el zip del mod en ${dir} (español (...).zip)`);
  process.exit(1);
}
const meta = JSON.parse(new AdmZip(`${dir}/${actual}`).readAsText('metadata.json'));
const deseado = `español (${meta.version}).zip`;
if (actual === deseado) {
  console.log(`El nombre ya usa la version actual: ${actual}`);
} else {
  renameSync(`${dir}/${actual}`, `${dir}/${deseado}`);
  console.log(`Renombrado: ${actual} -> ${deseado}`);
}
