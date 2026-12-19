import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (relative) => fs.readFileSync(path.join(ROOT, relative), 'utf8');

test('la app Android abre el portal del PC en la pestaña 26.2 y recuerda su dirección', () => {
  const html = read('android-app/index.html');
  assert.match(html, /iescraft-pc/);
  assert.match(html, /\/play\?client=v262/);
  assert.match(html, /change-server/);
});

test('Capacitor apunta a android-app y permite HTTP en la LAN (claro)', () => {
  const config = JSON.parse(read('capacitor.config.json'));
  assert.equal(config.webDir, 'android-app');
  assert.equal(config.server.cleartext, true);
  assert.equal(config.server.androidScheme, 'http');
});

test('la actividad Android permite contenido mixto (portal HTTP y puente ws://)', () => {
  const activity = read('android/app/src/main/java/es/iescraft/movil/MainActivity.java');
  assert.match(activity, /MIXED_CONTENT_ALWAYS_ALLOW/);
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.match(manifest, /usesCleartextTraffic="true"/);
});

test('el workflow compila el APK y puede subirlo a la Release', () => {
  const workflow = read('.github/workflows/apk-android.yml');
  assert.match(workflow, /assembleDebug/);
  assert.match(workflow, /IES-Craft\.apk/);
  assert.match(workflow, /gh release upload/);
});
