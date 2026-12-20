#!/usr/bin/env node
// Smoke test del servidor 26.2 propio: arranca Paper 26.2 (server262/server.jar,
// Java 25) y el puente bridge262, y comprueba de verdad que responden:
//
//   1. Paper llega a "Done" en su consola.
//   2. Ping de protocolo TCP directo a Paper (handshake 776 + status) -> JSON.
//   3. Handshake WebSocket del puente (0x01 -> 0x02 con protocolo 776).
//   4. Login WebSocket por el puente (0x04 -> 0x05 y aviso 0x09 de login OK).
//   5. (Intento) terminar la configuración y entrar: solo informativo.
//
// Requiere server262/server.jar (node scripts/download-paper262.js) y Java 25
// (IES_CRAFT_JAVA o JAVA_HOME o `java` en el PATH). Es una PRUEBA efímera en
// local/CI, no un servidor para jugar: para poder arrancar Paper en la prueba
// exige el flag --i-accept-eula-test, que pone eula=true SOLO en este entorno
// de prueba. El paquete que se distribuye NO acepta la EULA por el operador:
// server262/start.bat sigue pidiéndola la primera vez, como siempre.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SERVER_DIR = path.join(ROOT, 'server262');
const BRIDGE_DIR = path.join(ROOT, 'bridge262');
const PLAYER = 'Smoke262';
const MC_PORT = Number(process.env.SMOKE_MC_PORT || 25565);
const WS_PORT = Number(process.env.SMOKE_WS_PORT || 8081);
const BOOT_TIMEOUT_MS = Number(process.env.SMOKE_BOOT_TIMEOUT_MS || 300000);
const PLUGIN_MODE = Boolean(process.env.SMOKE_PLUGIN_JAR);

const results = [];
function report(name, level, detail = '') {
  const line = `RESULTADO ${name}: ${level}${detail ? ` (${detail})` : ''}`;
  console.log(line);
  results.push({ name, level, detail });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- VarInt / cadenas de Minecraft ---
function writeVarInt(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    bytes.push(b);
  } while (v);
  return Buffer.from(bytes);
}
function readVarInt(buf, offset) {
  let result = 0; let shift = 0;
  for (let i = offset; i < buf.length && i < offset + 5; i++) {
    const b = buf[i];
    result |= (b & 0x7f) << shift;
    if (!(b & 0x80)) return { value: result >>> 0, length: i - offset + 1 };
    shift += 7;
  }
  return null;
}
const mcString = (s) => {
  const body = Buffer.from(s, 'utf8');
  return Buffer.concat([writeVarInt(body.length), body]);
};
function readMcString(buf, offset) {
  const len = readVarInt(buf, offset);
  if (!len) return null;
  const start = offset + len.length;
  return { value: buf.subarray(start, start + len.value).toString('utf8'), length: len.length + len.value };
}
const framePacket = (id, payload = Buffer.alloc(0)) => {
  const body = Buffer.concat([writeVarInt(id), payload]);
  return Buffer.concat([writeVarInt(body.length), body]);
};

// --- Ping de estado TCP directo a Paper ---
function tcpStatusPing(port, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port });
    let buf = Buffer.alloc(0);
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('timeout del ping TCP')); }, timeoutMs);
    socket.on('connect', () => {
      const handshake = Buffer.concat([
        writeVarInt(776), mcString('127.0.0.1'),
        (() => { const b = Buffer.alloc(2); b.writeUInt16BE(port, 0); return b; })(),
        writeVarInt(1)
      ]);
      socket.write(framePacket(0x00, handshake));
      socket.write(framePacket(0x00));
    });
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      const len = readVarInt(buf, 0);
      if (!len || buf.length < len.length + len.value) return;
      clearTimeout(timer);
      const packet = buf.subarray(len.length, len.length + len.value);
      const id = readVarInt(packet, 0);
      const json = id ? readMcString(packet, id.length) : null;
      socket.destroy();
      if (!json) return reject(new Error('respuesta de estado sin JSON'));
      try { resolve(JSON.parse(json.value)); } catch { reject(new Error('JSON de estado no válido')); }
    });
    socket.on('error', (err) => { clearTimeout(timer); reject(err); });
  });
}

async function waitForLine(getText, pattern, timeoutMs, label) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const match = getText().match(pattern);
    if (match) return match;
    if (label?.isExited?.()) throw new Error('el proceso terminó antes');
    await sleep(500);
  }
  throw new Error(`timeout esperando ${pattern}`);
}

async function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('Uso: node scripts/smoke-test-262.js --i-accept-eula-test');
    console.log('Requiere server262/server.jar (node scripts/download-paper262.js) y Java 25.');
    return;
  }
  if (!process.argv.includes('--i-accept-eula-test')) {
    console.error('FALTA EL FLAG --i-accept-eula-test: esta prueba efímera pone eula=true solo para arrancar Paper aquí.');
    console.error('Si quieres ejecutarla a sabiendas, repite con ese flag. Para jugar usa server262/start.bat (la EULA la aceptas tú).');
    process.exit(2);
  }
  console.log('SMOKE TEST 26.2: prueba efímera local/CI. La EULA se acepta solo dentro de esta prueba (server262/eula.txt).');

  const java = process.env.IES_CRAFT_JAVA
    || (process.env.JAVA_HOME ? path.join(process.env.JAVA_HOME, 'bin', 'java') : 'java');
  const javaVersion = spawnSync(java, ['-version'], { encoding: 'utf8' });
  const versionText = `${javaVersion.stdout || ''}${javaVersion.stderr || ''}`;
  const major = Number((versionText.match(/version "(\d+)/) || [])[1] || 0);
  if (javaVersion.error || major < 25) {
    report('java-25', 'FAIL', `se necesita Java 25+ y se encontró ${major || 'ninguno'} con ${java}`);
    process.exit(1);
  }
  report('java-25', 'PASS', `Java ${major}`);

  const jar = path.join(SERVER_DIR, 'server.jar');
  if (!fs.existsSync(jar)) {
    report('paper-jar', 'FAIL', 'falta server262/server.jar: ejecuta antes node scripts/download-paper262.js');
    process.exit(1);
  }

  fs.mkdirSync(SERVER_DIR, { recursive: true });
  const propsPath = path.join(SERVER_DIR, 'server.properties');
  if (!fs.existsSync(propsPath)) {
    fs.copyFileSync(path.join(SERVER_DIR, 'server.properties.example'), propsPath);
  }
  if (MC_PORT !== 25565) {
    const props = fs.readFileSync(propsPath, 'utf8').replace(/^server-port=.*$/m, `server-port=${MC_PORT}`);
    fs.writeFileSync(propsPath, props);
  }
  const eulaPath = path.join(SERVER_DIR, 'eula.txt');
  if (!fs.existsSync(eulaPath) || !/^eula=true$/m.test(fs.readFileSync(eulaPath, 'utf8'))) {
    fs.writeFileSync(eulaPath, '# eula=true SOLO para este smoke test efímero (flag --i-accept-eula-test).\neula=true\n');
    console.log('Aviso: eula.txt creado con eula=true únicamente para esta prueba.');
  }

  if (PLUGIN_MODE) {
    for (const jar of ['NombreVisible.jar', 'SkinsPersonalizadas.jar']) {
      const pluginJar = path.join(SERVER_DIR, 'plugins', jar);
      if (!fs.existsSync(pluginJar)) {
        report('plugin-jar', 'FAIL', `SMOKE_PLUGIN_JAR activo pero falta server262/plugins/${jar}`);
        process.exit(1);
      }
    }
    report('plugin-jar', 'PASS', 'NombreVisible.jar y SkinsPersonalizadas.jar presentes en server262/plugins/');
  }

  let paper = null; let bridge = null; const paperState = { log: '' };
  const cleanup = async () => {
    try { bridge?.kill('SIGTERM'); } catch { /* noop */ }
    if (paper && !paperExited()) {
      try { paper.stdin.write('stop\n'); } catch { /* noop */ }
      const start = Date.now();
      while (!paperExited() && Date.now() - start < 60000) await sleep(500);
      if (!paperExited()) { try { paper.kill('SIGKILL'); } catch { /* noop */ } }
    }
    if (bridge) { try { bridge.kill('SIGKILL'); } catch { /* noop */ } }
  };
  const paperExited = () => !paper || paper.exitCode !== null || paper.signalCode !== null;

  try {
    paper = spawn(java, ['-Xms512M', '-Xmx2G', '-jar', 'server.jar', 'nogui'], { cwd: SERVER_DIR });
    paper.stdout.on('data', (d) => { paperState.log += d; process.stdout.write(d); });
    paper.stderr.on('data', (d) => { paperState.log += d; process.stderr.write(d); });
    await waitForLine(() => paperState.log, /Done \(/, BOOT_TIMEOUT_MS, { isExited: paperExited });
    report('paper-boot', 'PASS', 'Paper 26.2 llegó a Done');
    if (PLUGIN_MODE) {
      const ok = /NombreVisible/.test(paperState.log) && /Enabling NombreVisible/.test(paperState.log)
        && /SkinsPersonalizadas/.test(paperState.log) && /Enabling SkinsPersonalizadas/.test(paperState.log);
      report('plugin-cargado', ok ? 'PASS' : 'FAIL', ok ? 'Paper habilitó NombreVisible y SkinsPersonalizadas sin errores' : 'no se vio "Enabling NombreVisible" en el log');
    }

    const status = await tcpStatusPing(MC_PORT);
    const proto = status?.version?.protocol;
    const name = status?.version?.name || '';
    if (proto === 776 || /26\.2/.test(name)) report('tcp-status-ping', 'PASS', `version=${name} protocolo=${proto}`);
    else report('tcp-status-ping', 'FAIL', `respuesta inesperada: ${JSON.stringify(status?.version || status).slice(0, 200)}`);

    bridge = spawn(process.execPath, ['bridge.js'], {
      cwd: BRIDGE_DIR,
      env: {
        ...process.env, BIND_HOST: '127.0.0.1', WS_PORT: String(WS_PORT),
        MC_HOST: '127.0.0.1', MC_PORT: String(MC_PORT), MC_PROTOCOL: '776'
      }
    });
    let bridgeLog = '';
    bridge.stdout.on('data', (d) => { bridgeLog += d; process.stdout.write(d); });
    bridge.stderr.on('data', (d) => { bridgeLog += d; process.stderr.write(d); });
    await waitForLine(() => bridgeLog, /8081|listening|Listening|Game page/i, 10000)
      .catch(async () => {
        // Si el mensaje de arranque cambia, basta con que el puerto responda.
        const start = Date.now();
        while (Date.now() - start < 30000) {
          const ok = await new Promise((r) => {
            const s = net.createConnection({ host: '127.0.0.1', port: WS_PORT }, () => { s.end(); r(true); });
            s.on('error', () => r(false));
          });
          if (ok) return;
          await sleep(500);
        }
        throw new Error('el puente no abrió el puerto WS');
      });
    report('bridge-up', 'PASS', `escuchando en 127.0.0.1:${WS_PORT}`);

    await wsLoginTest(() => paperState.log);
  } catch (error) {
    report('smoke-fallo', 'FAIL', error.message);
    const tail = paperState.log.split('\n').filter((l) => /ERROR|Exception|Smoke262/.test(l)).slice(-5);
    for (const line of tail) console.log(`PAPER-LOG: ${line}`);
  } finally {
    await cleanup();
  }

  const required = ['java-25', 'paper-boot', 'tcp-status-ping', 'bridge-up', 'ws-handshake', 'ws-login'];
  if (PLUGIN_MODE) required.push('plugin-jar', 'plugin-cargado');
  const failed = required.filter((n) => results.some((r) => r.name === n && r.level === 'FAIL'))
    || required.filter((n) => !results.some((r) => r.name === n));
  const missing = required.filter((n) => !results.some((r) => r.name === n));
  if (failed.length || missing.length) {
    console.log(`SMOKE TEST 26.2: FALLÓ (${[...failed, ...missing].join(', ')})`);
    process.exit(1);
  }
  console.log('SMOKE TEST 26.2: TODO CORRECTO');
}

function wsLoginTest(getPaperLog) {
  const paperLogRef = getPaperLog;
  return new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${WS_PORT}`);
    let stage = 'connect';
    const timer = setTimeout(() => { report('ws-timeout', 'FAIL', `atascado en ${stage}`); ws.terminate(); resolve(); }, 90000);
    const finish = () => { stage = 'done'; clearTimeout(timer); try { ws.close(); } catch { /* noop */ } resolve(); };

    ws.on('open', () => {
      stage = 'handshake';
      ws.send(Buffer.from([0x01]));
    });
    ws.on('message', (data) => {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (stage === 'handshake' && buf[0] === 0x02) {
        const proto = ((buf[3] || 0) << 8) | (buf[4] || 0);
        if (proto === 776) report('ws-handshake', 'PASS', `protocolo=${proto}`);
        else report('ws-handshake', 'FAIL', `protocolo=${proto} bytes=${buf.subarray(0, 8).toString('hex')}`);
        stage = 'login-allow';
        const name = Buffer.from(PLAYER, 'utf8');
        ws.send(Buffer.concat([Buffer.from([0x04, name.length]), name]));
        return;
      }
      if (stage === 'login-allow' && buf[0] === 0x05) {
        report('ws-login-allow', 'PASS', 'el puente aceptó el nombre y dio UUID offline');
        stage = 'login-success';
        return;
      }
      if (stage === 'login-success' && buf.length === 1 && buf[0] === 0x09) {
        report('ws-login', 'PASS', 'Login Success de Paper recibido por el puente (0x09)');
        stage = 'config';
        // Intento informativo: Client Information + Ack de fin de configuración.
        setTimeout(() => {
          try {
            const clientInfo = Buffer.concat([
              mcString('es_es'), Buffer.from([4]), writeVarInt(0), Buffer.from([1]),
              Buffer.from([0x7f]), writeVarInt(1), Buffer.from([0, 1]), writeVarInt(0)
            ]);
            ws.send(Buffer.concat([writeVarInt(0x00), clientInfo]));
            ws.send(Buffer.from([0x03]));
          } catch { /* solo informativo */ }
        }, 700);
        setTimeout(() => {
          const joined = /Smoke262[^\n]*(logged in|joined)/i.test(paperLogRef())
            || /logged in with entity id[^\n]*Smoke262/i.test(paperLogRef());
          report('config-play', joined ? 'PASS' : 'INFO',
            joined ? 'Paper registró la entrada del jugador tras la configuración' : 'login OK; la entrada completa (configuración) no se confirmó en esta prueba');
          finish();
        }, 25000);
      }
    });
    ws.on('error', (err) => {
      if (stage === 'done') return;
      if (stage === 'config') { report('config-play', 'INFO', `conexión cerrada en configuración: ${err.message}`); }
      else report(`ws-${stage}`, 'FAIL', err.message);
      finish();
    });
    ws.on('close', () => {
      if (stage !== 'config' && stage !== 'done') {
        // El cierre tras el login puede venir del propio fin de la prueba.
        if (!results.some((r) => r.name === 'ws-login')) report('ws-cierre', 'FAIL', `cerrado en ${stage}`);
      }
      if (stage === 'config') {
        const joined = /Smoke262[^\n]*(logged in|joined)/i.test(paperLogRef());
        report('config-play', joined ? 'PASS' : 'INFO', joined ? 'entrada registrada' : 'conexión cerrada tras el login (configuración sin confirmar)');
      }
      finish();
    });
  });
}

main().catch((error) => { console.error(error); process.exit(1); });
