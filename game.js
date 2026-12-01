'use strict';

const COLS = 10;
const ROWS = 20;
const BLOCK = 30;

const COLORS = [
  null,
  '#4dd0e1', // I - cyan
  '#ffd54f', // O - yellow
  '#ba68c8', // T - purple
  '#81c784', // S - green
  '#e57373', // Z - red
  '#90caf9', // J - azul pálido
  '#ffb74d', // L - orange
  '#b0bec5', // N - tuerca (gris metálico)
];

const NUT = 8; // tipo de la pieza tuerca (reto)

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
  [[8,8,8],[8,0,8],[8,8,8]],                  // N - tuerca (reto, centro hueco)
];

const LINE_SCORES = [0, 100, 300, 500, 800];

const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d');
const nextCanvas = document.getElementById('next-canvas');
const nextCtx = nextCanvas.getContext('2d');
const scoreEl = document.getElementById('score');
const linesEl = document.getElementById('lines');
const levelEl = document.getElementById('level');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayScore = document.getElementById('overlay-score');
const restartBtn = document.getElementById('restart-btn');

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * (PIECES.length - 1)) + 1;
  const shape = PIECES[type].map(row => [...row]);
  return { type, shape, x: Math.floor(COLS / 2) - Math.floor(shape[0].length / 2), y: 0 };
}

function collide(shape, ox, oy) {
  for (let r = 0; r < shape.length; r++) {
    for (let c = 0; c < shape[r].length; c++) {
      if (!shape[r][c]) continue;
      const nx = ox + c;
      const ny = oy + r;
      if (nx < 0 || nx >= COLS || ny >= ROWS) return true;
      if (ny >= 0 && board[ny][nx]) return true;
    }
  }
  return false;
}

function rotateCW(shape) {
  const rows = shape.length, cols = shape[0].length;
  const result = Array.from({ length: cols }, () => new Array(rows).fill(0));
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++)
      result[c][rows - 1 - r] = shape[r][c];
  return result;
}

function tryRotate() {
  const rotated = rotateCW(current.shape);
  const kicks = [0, -1, 1, -2, 2];
  for (const kick of kicks) {
    if (!collide(rotated, current.x + kick, current.y)) {
      current.shape = rotated;
      current.x += kick;
      return;
    }
  }
}

function merge() {
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        board[current.y + r][current.x + c] = current.shape[r][c];
}

function clearLines() {
  let cleared = 0;
  for (let r = ROWS - 1; r >= 0; r--) {
    if (board[r].every(v => v !== 0)) {
      board.splice(r, 1);
      board.unshift(new Array(COLS).fill(0));
      cleared++;
      r++;
    }
  }
  if (cleared) {
    lines += cleared;
    score += (LINE_SCORES[cleared] || 0) * level;
    level = Math.floor(lines / 10) + 1;
    dropInterval = Math.max(100, 1000 - (level - 1) * 90);
    updateHUD();
  }
}

function ghostY() {
  let gy = current.y;
  while (!collide(current.shape, current.x, gy + 1)) gy++;
  return gy;
}

function hardDrop() {
  const gy = ghostY();
  score += (gy - current.y) * 2;
  current.y = gy;
  lockPiece();
}

function softDrop() {
  if (!collide(current.shape, current.x, current.y + 1)) {
    current.y++;
    score += 1;
    updateHUD();
  } else {
    lockPiece();
  }
}

function lockPiece() {
  merge();
  clearLines();
  spawn();
}

function spawn() {
  current = next;
  next = randomPiece();
  if (collide(current.shape, current.x, current.y)) {
    endGame();
  }
  drawNext();
}

function updateHUD() {
  scoreEl.textContent = score.toLocaleString();
  linesEl.textContent = lines;
  levelEl.textContent = level;
}

function drawBlock(context, x, y, colorIndex, size, alpha) {
  if (!colorIndex) return;
  const a = alpha ?? 1;
  context.globalAlpha = a;
  // Cada skin pinta el bloque a su manera (ver sección "Skins").
  skin.drawBlock(context, x * size, y * size, size, skin.colors[colorIndex], a);
  context.globalAlpha = 1;
}

// Dibuja el agujero circular de la tuerca en la celda central de la pieza (x, y = esquina superior izquierda).
function drawNutHole(context, x, y, size, alpha) {
  const cx = (x + 1.5) * size;
  const cy = (y + 1.5) * size;
  context.globalAlpha = alpha ?? 1;
  context.beginPath();
  context.arc(cx, cy, size * 0.38, 0, Math.PI * 2);
  context.fillStyle = skin.holeColor;
  context.fill();
  context.lineWidth = 3;
  context.strokeStyle = skin.colors[NUT];
  context.stroke();
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = skin.gridColor;
  ctx.lineWidth = 0.5;
  for (let c = 1; c < COLS; c++) {
    ctx.beginPath();
    ctx.moveTo(c * BLOCK, 0);
    ctx.lineTo(c * BLOCK, ROWS * BLOCK);
    ctx.stroke();
  }
  for (let r = 1; r < ROWS; r++) {
    ctx.beginPath();
    ctx.moveTo(0, r * BLOCK);
    ctx.lineTo(COLS * BLOCK, r * BLOCK);
    ctx.stroke();
  }
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();

  // board
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++)
      drawBlock(ctx, c, r, board[r][c], BLOCK);

  // ghost
  const gy = ghostY();
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      if (current.shape[r][c])
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, skin.ghostAlpha);
  if (current.type === NUT) drawNutHole(ctx, current.x, gy, BLOCK, skin.ghostAlpha);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
  if (current.type === NUT) drawNutHole(ctx, current.x, current.y, BLOCK);
}

function drawNext() {
  const NB = 30;
  nextCtx.clearRect(0, 0, nextCanvas.width, nextCanvas.height);
  const shape = next.shape;
  const offX = Math.floor((4 - shape[0].length) / 2);
  const offY = Math.floor((4 - shape.length) / 2);
  for (let r = 0; r < shape.length; r++)
    for (let c = 0; c < shape[r].length; c++)
      drawBlock(nextCtx, offX + c, offY + r, shape[r][c], NB);
  if (next.type === NUT) drawNutHole(nextCtx, offX, offY, NB);
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  overlay.classList.remove('hidden');
}

function togglePause() {
  if (gameOver) return;
  paused = !paused;
  if (!paused) {
    lastTime = performance.now();
    loop(lastTime);
  } else {
    cancelAnimationFrame(animId);
    overlayTitle.textContent = 'PAUSA';
    overlayScore.textContent = '';
    overlay.classList.remove('hidden');
  }
}

function loop(ts) {
  const dt = ts - lastTime;
  lastTime = ts;
  dropAccum += dt;
  if (dropAccum >= dropInterval) {
    dropAccum = 0;
    if (!collide(current.shape, current.x, current.y + 1)) {
      current.y++;
    } else {
      lockPiece();
    }
  }
  draw();
  animId = requestAnimationFrame(loop);
}

function init() {
  board = createBoard();
  score = 0;
  lines = 0;
  level = 1;
  paused = false;
  gameOver = false;
  dropInterval = 1000;
  dropAccum = 0;
  lastTime = performance.now();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (e.code === 'KeyP') { togglePause(); return; }
  if (paused || gameOver) return;
  switch (e.code) {
    case 'ArrowLeft':
      if (!collide(current.shape, current.x - 1, current.y)) current.x--;
      break;
    case 'ArrowRight':
      if (!collide(current.shape, current.x + 1, current.y)) current.x++;
      break;
    case 'ArrowDown':
      softDrop();
      break;
    case 'ArrowUp':
    case 'KeyX':
      tryRotate();
      break;
    case 'Space':
      e.preventDefault();
      hardDrop();
      break;
  }
  updateHUD();
});

restartBtn.addEventListener('click', init);

// ---- Skins ----
// Cada skin define su paleta (índice = tipo de pieza, 0 = vacío), los colores del
// tablero y su propia función para pintar un bloque. drawBlock, drawGrid,
// drawNutHole, draw y drawNext delegan en la skin activa (`skin`).
// El fondo de los canvas se pinta por CSS (variables según `data-skin` en <html>).

const SKIN_STORAGE_KEY = 'tetris.skin';

// Traza un rectángulo con esquinas redondeadas (sin depender de ctx.roundRect).
function roundedRectPath(context, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  context.beginPath();
  context.moveTo(x + rr, y);
  context.arcTo(x + w, y, x + w, y + h, rr);
  context.arcTo(x + w, y + h, x, y + h, rr);
  context.arcTo(x, y + h, x, y, rr);
  context.arcTo(x, y, x + w, y, rr);
  context.closePath();
}

// Retro: bloque cuadrado de color plano con un brillo superior (aspecto original).
function drawBlockRetro(context, px, py, size, color) {
  context.fillStyle = color;
  context.fillRect(px + 1, py + 1, size - 2, size - 2);
  context.fillStyle = 'rgba(255,255,255,0.12)';
  context.fillRect(px + 1, py + 1, size - 2, 4);
}

// Neon: relleno translúcido y contorno luminoso con shadowBlur.
function drawBlockNeon(context, px, py, size, color, alpha) {
  const glow = alpha >= 1; // el fantasma no brilla (más legible y más barato)
  context.globalAlpha = alpha * 0.28;
  context.fillStyle = color;
  context.fillRect(px + 3, py + 3, size - 6, size - 6);
  context.globalAlpha = alpha;
  context.shadowColor = color;
  context.shadowBlur = glow ? size * 0.4 : 0;
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.strokeRect(px + 3, py + 3, size - 6, size - 6);
  context.shadowBlur = 0; // no afectar a la rejilla ni a otros dibujos
  // núcleo brillante para dar sensación de tubo de neón
  context.fillStyle = 'rgba(255,255,255,0.55)';
  context.fillRect(px + size / 2 - 1, py + size / 2 - 1, 2, 2);
}

// Pastel: rectángulo redondeado suave con brillo y borde tenue.
function drawBlockPastel(context, px, py, size, color) {
  const r = size * 0.28;
  roundedRectPath(context, px + 2, py + 2, size - 4, size - 4, r);
  context.fillStyle = color;
  context.fill();
  context.strokeStyle = 'rgba(0,0,0,0.12)';
  context.lineWidth = 1;
  context.stroke();
  roundedRectPath(context, px + 5, py + 4, size - 10, size * 0.28, r * 0.6);
  context.fillStyle = 'rgba(255,255,255,0.4)';
  context.fill();
}

// Pixel art: contorno oscuro, bisel claro/oscuro y textura de píxeles en damero.
function drawBlockPixel(context, px, py, size, color) {
  const p = Math.max(2, Math.round(size / 10)); // tamaño del "píxel"
  context.fillStyle = '#111111';
  context.fillRect(px, py, size, size);
  context.fillStyle = color;
  context.fillRect(px + 1, py + 1, size - 2, size - 2);
  // bisel: luz arriba/izquierda, sombra abajo/derecha
  context.fillStyle = 'rgba(255,255,255,0.45)';
  context.fillRect(px + 1, py + 1, size - 2, p);
  context.fillRect(px + 1, py + 1, p, size - 2);
  context.fillStyle = 'rgba(0,0,0,0.4)';
  context.fillRect(px + 1, py + size - 1 - p, size - 2, p);
  context.fillRect(px + size - 1 - p, py + 1, p, size - 2);
  // textura interior en damero
  const start = 1 + p * 2;
  const end = size - 1 - p * 2;
  for (let ty = start, j = 0; ty + p <= end; ty += p, j++) {
    for (let tx = start, i = 0; tx + p <= end; tx += p, i++) {
      if ((i + j) % 2) continue;
      context.fillStyle = (i + j) % 4 === 0 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.12)';
      context.fillRect(px + tx, py + ty, p, p);
    }
  }
}

// Paletas: índice 0 vacío; 1–8 = I, O, T, S, Z, J, L, tuerca.
const SKINS = {
  retro: {
    name: 'Retro',
    colors: COLORS,
    gridColor: '#22222e',
    holeColor: '#0f0f17',
    ghostAlpha: 0.2,
    drawBlock: drawBlockRetro,
  },
  neon: {
    name: 'Neon',
    colors: [null, '#00f0ff', '#fff200', '#d400ff', '#39ff14', '#ff073a', '#2f7bff', '#ff8c00', '#e0e0ff'],
    gridColor: '#101020',
    holeColor: '#000000',
    ghostAlpha: 0.35,
    drawBlock: drawBlockNeon,
  },
  pastel: {
    name: 'Pastel',
    colors: [null, '#a0e7e5', '#fff1a8', '#d7b8f3', '#b9fbc0', '#ffb5c2', '#bcd4ff', '#ffd6a5', '#dcdce6'],
    gridColor: '#353147',
    holeColor: '#2a2737',
    ghostAlpha: 0.25,
    drawBlock: drawBlockPastel,
  },
  pixel: {
    name: 'Pixel art',
    colors: [null, '#3cbcfc', '#f8b800', '#b853f8', '#58d854', '#e40058', '#0078f8', '#f87858', '#a4a4a4'],
    gridColor: '#1e1e2e',
    holeColor: '#141420',
    ghostAlpha: 0.25,
    drawBlock: drawBlockPixel,
  },
};

let skin = SKINS.retro;

const skinSelect = document.getElementById('skin-select');

// Activa una skin: actualiza las variables CSS (vía data-skin), el selector y redibuja sin recargar.
function applySkin(key, persist = true) {
  if (!Object.prototype.hasOwnProperty.call(SKINS, key)) key = 'retro';
  skin = SKINS[key];
  document.documentElement.dataset.skin = key;
  skinSelect.value = key;
  if (persist) {
    try { localStorage.setItem(SKIN_STORAGE_KEY, key); } catch (e) {}
  }
  // El bucle redibuja en cada frame, pero en pausa / game over está detenido.
  if (current) draw();
  if (next) drawNext();
}

function loadSkin() {
  try { return localStorage.getItem(SKIN_STORAGE_KEY); } catch (e) { return null; }
}

for (const [key, s] of Object.entries(SKINS)) {
  const opt = document.createElement('option');
  opt.value = key;
  opt.textContent = s.name;
  skinSelect.appendChild(opt);
}

skinSelect.addEventListener('change', () => {
  applySkin(skinSelect.value);
  skinSelect.blur(); // devolver el teclado al juego
});

// Si el selector conserva el foco, las teclas del juego no deben cambiar la skin.
skinSelect.addEventListener('keydown', e => {
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space', 'KeyP', 'KeyX'].includes(e.code)) {
    e.preventDefault();
    skinSelect.blur();
  }
});

applySkin(loadSkin(), false);

// ---- Fin skins ----

init();
