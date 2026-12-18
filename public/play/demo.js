// Demo voxel 2D integrada: jugable sin cliente externo ni backend.
// No es Minecraft: es un patio de pruebas honesto mientras el cliente
// completo no está instalado o los backends no están arrancados.
const TILE = 36;
const COLS = 120;
const ROWS = 18;
const VIEW_W = 32;
const VIEW_H = 18;
const STORAGE_KEY = 'quenq-demo-world-v1';
const BLOCK_NAMES = { 1: 'Hierba', 2: 'Tierra', 3: 'Piedra', 4: 'Madera', 5: 'Hojas', 6: 'Cristal', 7: 'Roca madre' };
const COLORS = {
  1: ['#62b23c', '#8a5a33'],
  2: ['#8a5a33', '#754d2a'],
  3: ['#8d8d8d', '#747474'],
  4: ['#a97c50', '#8a623c'],
  5: ['#3f9e2c', '#35911f'],
  6: ['rgba(170,220,255,0.65)', 'rgba(170,220,255,0.65)'],
  7: ['#3a3a3a', '#2b2b2b'],
};

function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) ^ 0x5bf03635;
  h = (h ^ (h >> 13)) * 1274126177;
  return ((h ^ (h >> 16)) >>> 0) / 4294967295;
}

function surfaceHeight(x) {
  return 11 + Math.round(Math.sin(x * 0.22) * 1.4 + Math.sin(x * 0.05) * 1.2);
}

function generateWorld() {
  const world = Array.from({ length: ROWS }, () => Array(COLS).fill(0));
  for (let x = 0; x < COLS; x++) {
    const ground = surfaceHeight(x);
    for (let y = ground; y < ROWS; y++) {
      if (y === ROWS - 1) world[y][x] = 7;
      else if (y === ground) world[y][x] = 1;
      else if (y < ground + 3) world[y][x] = 2;
      else world[y][x] = 3;
    }
    // Árboles cada ~11 columnas
    if (x % 11 === 5 && x > 2 && x < COLS - 3) {
      const top = ground - 1;
      for (let t = 0; t < 3; t++) world[top - t][x] = 4;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = 0; dy <= 1; dy++) {
          const lx = x + dx;
          const ly = top - 2 - dy;
          if (world[ly][lx] === 0) world[ly][lx] = 5;
        }
      }
      world[top - 4][x] = 5;
    }
  }
  return world;
}

function loadWorld() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return generateWorld();
    const rows = raw.split('/');
    if (rows.length !== ROWS) return generateWorld();
    return rows.map((row) => row.padEnd(COLS, '0').slice(0, COLS).split('').map((c) => Number(c) || 0));
  } catch {
    return generateWorld();
  }
}

function saveWorld(world) {
  try {
    localStorage.setItem(STORAGE_KEY, world.map((row) => row.join('')).join('/'));
  } catch { /* almacenamiento no disponible: la partida sigue en memoria */ }
}

export function startDemo(canvas, { onInfo } = {}) {
  const ctx = canvas.getContext('2d');
  let world = loadWorld();
  let selected = 1;
  let camX = 0;
  let frameCount = 0;

  const player = {
    x: COLS / 2,
    y: surfaceHeight(Math.floor(COLS / 2)) - 2,
    w: 0.7,
    h: 1.8,
    vx: 0,
    vy: 0,
    onGround: false,
    face: 1,
  };

  const keys = new Set();
  const clouds = Array.from({ length: 7 }, (_, i) => ({ x: i * 170 + 40, y: 24 + (i % 3) * 26, s: 0.6 + (i % 3) * 0.25 }));

  const solidAt = (tx, ty) => {
    if (tx < 0 || tx >= COLS) return true;
    if (ty < 0) return false;
    if (ty >= ROWS) return true;
    return world[ty][tx] !== 0;
  };

  function collides(x, y) {
    const x0 = Math.floor(x);
    const x1 = Math.floor(x + player.w);
    const y0 = Math.floor(y);
    const y1 = Math.floor(y + player.h - 0.001);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        if (solidAt(tx, ty)) return true;
      }
    }
    return false;
  }

  function step(dt) {
    const speed = 6.5;
    const jumpPower = 11;
    const gravity = 26;
    let move = 0;
    if (keys.has('left')) move -= 1;
    if (keys.has('right')) move += 1;
    player.vx = move * speed;
    if (move !== 0) player.face = move > 0 ? 1 : -1;

    if ((keys.has('jump')) && player.onGround) {
      player.vy = -jumpPower;
      player.onGround = false;
    }
    player.vy = Math.min(player.vy + gravity * dt, 18);

    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      const nx = player.x + player.vx * sdt;
      if (!collides(nx, player.y)) player.x = nx;
      const ny = player.y + player.vy * sdt;
      if (!collides(player.x, ny)) {
        player.y = ny;
        player.onGround = false;
      } else {
        if (player.vy > 0) player.onGround = true;
        player.vy = 0;
      }
    }
    player.x = Math.max(0.5, Math.min(COLS - player.w - 0.5, player.x));
    camX += ((player.x + player.w / 2 - VIEW_W / 2) - camX) * Math.min(1, dt * 8);
    camX = Math.max(0, Math.min(COLS - VIEW_W, camX));
    for (const cloud of clouds) {
      cloud.x += cloud.s * dt * 12;
      if (cloud.x > COLS * TILE + 80) cloud.x = -120;
    }
  }

  function drawTile(type, px, py, tx, ty) {
    const [main, dark] = COLORS[type];
    ctx.fillStyle = main;
    ctx.fillRect(px, py, TILE, TILE);
    if (type === 1) {
      ctx.fillStyle = '#8a5a33';
      ctx.fillRect(px, py + TILE * 0.38, TILE, TILE * 0.62);
      ctx.fillStyle = '#62b23c';
      ctx.fillRect(px, py, TILE, TILE * 0.38);
    }
    ctx.fillStyle = dark;
    const seed = hash2(tx, ty);
    for (let i = 0; i < 3; i++) {
      const sx = px + ((seed * (i + 3) * 37) % 26) + 3;
      const sy = py + ((seed * (i + 5) * 53) % 24) + 4;
      ctx.fillRect(sx, sy, 5, 4);
    }
    if (type === 6) {
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.strokeRect(px + 1.5, py + 1.5, TILE - 3, TILE - 3);
      ctx.beginPath();
      ctx.moveTo(px + 8, py + TILE - 8);
      ctx.lineTo(px + TILE - 10, py + 8);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  }

  function drawPlayer() {
    const px = (player.x - camX) * TILE;
    const py = player.y * TILE;
    const w = player.w * TILE;
    const h = player.h * TILE;
    const head = h * 0.28;
    // piernas
    ctx.fillStyle = '#2e4a9e';
    const walkPhase = keys.has('left') || keys.has('right') ? Math.sin(performance.now() / 90) * 4 : 0;
    ctx.fillRect(px + w * 0.12, py + h * 0.72 - Math.abs(walkPhase) * 0.3, w * 0.3, h * 0.28);
    ctx.fillRect(px + w * 0.58, py + h * 0.72 - Math.abs(-walkPhase) * 0.3, w * 0.3, h * 0.28);
    // torso
    ctx.fillStyle = '#17a2a2';
    ctx.fillRect(px + w * 0.08, py + head, w * 0.84, h * 0.44);
    // cabeza
    ctx.fillStyle = '#e8b88a';
    ctx.fillRect(px + w * 0.14, py, w * 0.72, head);
    ctx.fillStyle = '#5a3a1a';
    ctx.fillRect(px + w * 0.14, py, w * 0.72, head * 0.32);
    // ojos según dirección
    ctx.fillStyle = '#1b1b1b';
    const eyeOff = player.face > 0 ? w * 0.16 : -w * 0.05;
    ctx.fillRect(px + w * 0.34 + eyeOff, py + head * 0.48, w * 0.13, head * 0.2);
    ctx.fillRect(px + w * 0.56 + eyeOff, py + head * 0.48, w * 0.13, head * 0.2);
  }

  function draw() {
    const W = canvas.width;
    const H = canvas.height;
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#79c4f2');
    sky.addColorStop(0.7, '#bfe6ff');
    sky.addColorStop(1, '#dff3ff');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // sol
    ctx.fillStyle = '#ffdf6b';
    ctx.fillRect(W - 120, 36, 52, 52);
    // nubes
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    for (const cloud of clouds) {
      const cx = cloud.x - camX * TILE * 0.35;
      if (cx < -160 || cx > W + 160) continue;
      ctx.fillRect(cx, cloud.y, 84 * cloud.s, 20 * cloud.s);
      ctx.fillRect(cx + 18 * cloud.s, cloud.y - 12 * cloud.s, 44 * cloud.s, 14 * cloud.s);
    }

    const x0 = Math.floor(camX) - 1;
    const x1 = Math.min(COLS - 1, x0 + VIEW_W + 2);
    for (let ty = 0; ty < ROWS; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const type = world[ty][tx];
        if (!type) continue;
        drawTile(type, (tx - camX) * TILE, ty * TILE, tx, ty);
      }
    }
    drawPlayer();
  }

  function canvasTileFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const cx = (event.clientX - rect.left) * scaleX;
    const cy = (event.clientY - rect.top) * scaleY;
    return {
      tx: Math.floor(cx / TILE + camX),
      ty: Math.floor(cy / TILE),
      cx,
      cy,
    };
  }

  function playerTileOverlaps(tx, ty) {
    return tx >= Math.floor(player.x) && tx <= Math.floor(player.x + player.w)
      && ty >= Math.floor(player.y) && ty <= Math.floor(player.y + player.h - 0.001);
  }

  function reachOk(tx, ty) {
    const pcx = player.x + player.w / 2;
    const pcy = player.y + player.h / 2;
    return Math.hypot(tx + 0.5 - pcx, ty + 0.5 - pcy) <= 6.5;
  }

  // En móvil no hay clic derecho: el botón ⛏/🧱 decide si tocar rompe o coloca.
  // Con ratón manda el botón: izquierdo rompe, derecho coloca.
  let touchAction = 'break';

  function breakAt(tx, ty) {
    if (world[ty][tx] !== 0 && world[ty][tx] !== 7 && reachOk(tx, ty)) {
      world[ty][tx] = 0;
      saveWorld(world);
    }
  }

  function placeAt(tx, ty) {
    if (world[ty][tx] === 0 && !playerTileOverlaps(tx, ty) && reachOk(tx, ty)) {
      world[ty][tx] = selected;
      saveWorld(world);
    }
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0 && event.button !== 2) return;
    const { tx, ty } = canvasTileFromEvent(event);
    if (tx < 0 || tx >= COLS || ty < 0 || ty >= ROWS) return;
    const isTouch = event.pointerType === 'touch' || event.pointerType === 'pen';
    if (isTouch) {
      if (touchAction === 'place') placeAt(tx, ty);
      else breakAt(tx, ty);
    } else if (event.button === 2) {
      placeAt(tx, ty);
    } else {
      breakAt(tx, ty);
    }
    event.preventDefault();
  }

  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  canvas.addEventListener('pointerdown', onPointerDown);

  const nameFor = (code) => ({ KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', Space: 'jump', KeyW: 'jump', ArrowUp: 'jump' }[code]);
  const keyDown = (event) => {
    const name = nameFor(event.code);
    if (name) {
      keys.add(name);
      if (event.code === 'Space') event.preventDefault();
    }
    const digit = /^Digit([1-6])$/.exec(event.code);
    if (digit) setSelected(Number(digit[1]));
  };
  const keyUp = (event) => {
    const name = nameFor(event.code);
    if (name) keys.delete(name);
  };
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);

  function setSelected(block) {
    selected = block;
    document.querySelectorAll('.swatch[data-block]').forEach((el) => {
      el.classList.toggle('is-active', Number(el.dataset.block) === block);
    });
    onInfo?.(`Bloque: ${BLOCK_NAMES[block] ?? block}`);
  }

  document.querySelectorAll('.swatch[data-block]').forEach((el) => {
    el.addEventListener('click', () => setSelected(Number(el.dataset.block)));
  });

  function setTouchAction(action) {
    touchAction = action === 'place' ? 'place' : 'break';
    document.querySelectorAll('[data-demo-action]').forEach((el) => {
      el.classList.toggle('is-active', el.dataset.demoAction === touchAction);
    });
    onInfo?.(touchAction === 'place'
      ? `Colocar: toca un hueco para poner ${BLOCK_NAMES[selected] ?? selected}.`
      : 'Romper: toca un bloque para quitarlo.');
  }

  document.querySelectorAll('[data-demo-action]').forEach((el) => {
    el.addEventListener('click', () => setTouchAction(el.dataset.demoAction));
  });

  document.querySelectorAll('[data-touch]').forEach((el) => {
    const name = el.dataset.touch;
    const press = (event) => { keys.add(name); event.preventDefault(); };
    const release = () => keys.delete(name);
    el.addEventListener('pointerdown', press);
    el.addEventListener('pointerup', release);
    el.addEventListener('pointerleave', release);
    el.addEventListener('pointercancel', release);
  });

  const resetBtn = document.getElementById('resetDemoBtn');
  resetBtn?.addEventListener('click', () => {
    world = generateWorld();
    player.x = COLS / 2;
    player.y = surfaceHeight(Math.floor(COLS / 2)) - 2;
    player.vx = 0;
    player.vy = 0;
    camX = Math.max(0, player.x - VIEW_W / 2);
    saveWorld(world);
    onInfo?.('Demo reiniciada.');
  });

  let raf = 0;
  let last = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(dt);
    draw();
    frameCount++;
    if (frameCount === 1) window.__quenqDemoReady = true;
    if (frameCount % 30 === 0) {
      onInfo?.(`${BLOCK_NAMES[selected]} · Posición ${Math.floor(player.x)}, ${Math.floor(player.y)}`);
    }
    raf = requestAnimationFrame(loop);
  }
  raf = requestAnimationFrame(loop);

  return {
    destroy() {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', keyDown);
      window.removeEventListener('keyup', keyUp);
    },
    setSelected,
    getSelected: () => selected,
    setTouchAction,
    getTouchAction: () => touchAction,
  };
}
