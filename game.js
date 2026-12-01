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
];

const PIECES = [
  null,
  [[0,0,0,0],[1,1,1,1],[0,0,0,0],[0,0,0,0]], // I
  [[2,2],[2,2]],                               // O
  [[0,3,0],[3,3,3],[0,0,0]],                  // T
  [[0,4,4],[4,4,0],[0,0,0]],                  // S
  [[5,5,0],[0,5,5],[0,0,0]],                  // Z
  [[6,0,0],[6,6,6],[0,0,0]],                  // J
  [[0,0,7],[7,7,7],[0,0,0]],                  // L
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
const themeToggle = document.getElementById('theme-toggle');

// Valores de tema usados por el canvas (se actualizan en applyTheme)
let gridColor = '#22222e';
let highlightColor = 'rgba(255,255,255,0.12)';
let ghostAlpha = 0.2;
let blockOutline = null;

let board, current, next, score, lines, level, paused, gameOver, lastTime, dropAccum, dropInterval, animId;

function createBoard() {
  return Array.from({ length: ROWS }, () => new Array(COLS).fill(0));
}

function randomPiece() {
  const type = Math.floor(Math.random() * 7) + 1;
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
  registrarCombo(cleared);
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
  const color = COLORS[colorIndex];
  context.globalAlpha = alpha ?? 1;
  context.fillStyle = color;
  context.fillRect(x * size + 1, y * size + 1, size - 2, size - 2);
  // highlight
  if (blockOutline) {
    context.strokeStyle = blockOutline;
    context.lineWidth = 1;
    context.strokeRect(x * size + 1.5, y * size + 1.5, size - 3, size - 3);
  }
  context.fillStyle = highlightColor;
  context.fillRect(x * size + 1, y * size + 1, size - 2, 4);
  context.globalAlpha = 1;
}

function drawGrid() {
  ctx.strokeStyle = gridColor;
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
        drawBlock(ctx, current.x + c, gy + r, current.shape[r][c], BLOCK, ghostAlpha);

  // current piece
  for (let r = 0; r < current.shape.length; r++)
    for (let c = 0; c < current.shape[r].length; c++)
      drawBlock(ctx, current.x + c, current.y + r, current.shape[r][c], BLOCK);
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
}

function endGame() {
  gameOver = true;
  cancelAnimationFrame(animId);
  overlayTitle.textContent = 'GAME OVER';
  overlayScore.textContent = `Puntuación: ${score.toLocaleString()}`;
  overlay.classList.remove('hidden');
  mostrarRecordsGameOver();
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
  prepararRecordsPartida();
  next = randomPiece();
  spawn();
  updateHUD();
  overlay.classList.add('hidden');
  cancelAnimationFrame(animId);
  animId = requestAnimationFrame(loop);
}

document.addEventListener('keydown', e => {
  if (teclaCapturadaPorRecords(e)) return;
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

function applyTheme(theme, persist = true) {
  const light = theme === 'light';
  document.documentElement.dataset.theme = light ? 'light' : 'dark';
  themeToggle.textContent = light ? '☾ Oscuro' : '☀ Claro';
  themeToggle.setAttribute('aria-pressed', String(light));
  gridColor = getComputedStyle(document.documentElement).getPropertyValue('--grid').trim() || '#22222e';
  highlightColor = light ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.12)';
  ghostAlpha = light ? 0.4 : 0.2;
  blockOutline = light ? 'rgba(0,0,0,0.35)' : null;
  if (persist) {
    try { localStorage.setItem('theme', theme); } catch (e) {}
  }
  if (current && next) { draw(); drawNext(); }
  else { ctx.clearRect(0, 0, canvas.width, canvas.height); drawGrid(); } // pantalla de inicio
}

themeToggle.addEventListener('mousedown', e => e.preventDefault());
themeToggle.addEventListener('click', () => {
  applyTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light');
  themeToggle.blur();
});

let savedTheme = null;
try { savedTheme = localStorage.getItem('theme'); } catch (e) {}
applyTheme(savedTheme === 'light' ? 'light' : 'dark', false);

// ---- Records ----
// Top 5 de puntuaciones y estadísticas históricas guardadas en localStorage.
// Si localStorage no está disponible o contiene datos corruptos, el juego
// sigue funcionando con una lista vacía.

const CLAVE_RECORDS = 'tetris.records';
const CLAVE_STATS = 'tetris.stats';
const CLAVE_NOMBRE = 'tetris.ultimoNombre';
const MAX_RECORDS = 5;
const MAX_NOMBRE = 12;

const recordsEl = document.getElementById('records');
const recordsPartidaEl = document.getElementById('records-partida');
const recordsFormEl = document.getElementById('records-form');
const recordsNombreEl = document.getElementById('records-nombre');
const recordsGuardarBtn = document.getElementById('records-guardar');
const recordsMensajeEl = document.getElementById('records-mensaje');
const recordsCuerpoEl = document.getElementById('records-cuerpo');
const recordsHistoricoEl = document.getElementById('records-historico');
const recordsBorrarBtn = document.getElementById('records-borrar');

let combo = 0;              // piezas consecutivas que han limpiado al menos una línea
let mejorCombo = 0;         // mejor combo de la partida actual
let enInicio = false;       // true mientras se muestra la pantalla de inicio
let recordPendiente = false; // la partida terminada entra en el top y aún no se ha guardado
let recordActual = null;    // registro de la partida actual (para resaltarlo en la tabla)

function leerJSON(clave) {
  try {
    const texto = localStorage.getItem(clave);
    return texto ? JSON.parse(texto) : null;
  } catch (e) {
    return null;
  }
}

function escribirJSON(clave, valor) {
  try { localStorage.setItem(clave, JSON.stringify(valor)); } catch (e) {}
}

function entero(v) {
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

function cargarRecords() {
  const datos = leerJSON(CLAVE_RECORDS);
  if (!Array.isArray(datos)) return [];
  return datos
    .filter(r => r && typeof r === 'object' && typeof r.nombre === 'string' && Number.isFinite(r.puntuacion))
    .map(r => ({
      nombre: r.nombre.slice(0, MAX_NOMBRE),
      puntuacion: entero(r.puntuacion),
      lineas: entero(r.lineas),
      mejorCombo: entero(r.mejorCombo),
      fecha: typeof r.fecha === 'string' ? r.fecha : '',
    }))
    .sort((a, b) => b.puntuacion - a.puntuacion)
    .slice(0, MAX_RECORDS);
}

function cargarStats() {
  const datos = leerJSON(CLAVE_STATS);
  const valido = datos && typeof datos === 'object';
  return {
    mejorCombo: valido ? entero(datos.mejorCombo) : 0,
    maxLineas: valido ? entero(datos.maxLineas) : 0,
  };
}

function cargarUltimoNombre() {
  try {
    const nombre = localStorage.getItem(CLAVE_NOMBRE);
    return typeof nombre === 'string' ? nombre.slice(0, MAX_NOMBRE) : '';
  } catch (e) {
    return '';
  }
}

function entraEnTop(puntos, records) {
  if (puntos <= 0) return false;
  return records.length < MAX_RECORDS || puntos > records[records.length - 1].puntuacion;
}

// Llamado desde clearLines() tras fijar cada pieza; no afecta a la puntuación.
function registrarCombo(limpiadas) {
  if (limpiadas > 0) {
    combo++;
    if (combo > mejorCombo) mejorCombo = combo;
  } else {
    combo = 0;
  }
}

// Llamado desde init(): reinicia el estado de records de la partida y oculta la tabla.
function prepararRecordsPartida() {
  combo = 0;
  mejorCombo = 0;
  enInicio = false;
  recordPendiente = false;
  recordActual = null;
  recordsEl.classList.add('hidden');
  recordsFormEl.classList.add('hidden');
  overlay.classList.remove('inicio');
  restartBtn.textContent = 'Reiniciar';
}

function pintarTabla() {
  const records = cargarRecords();
  recordsCuerpoEl.replaceChildren();
  if (!records.length) {
    const fila = document.createElement('tr');
    const celda = document.createElement('td');
    celda.colSpan = 5;
    celda.className = 'vacio';
    celda.textContent = 'Todavía no hay records';
    fila.appendChild(celda);
    recordsCuerpoEl.appendChild(fila);
  }
  records.forEach((r, i) => {
    const fila = document.createElement('tr');
    const esActual = recordActual && r.fecha === recordActual.fecha &&
      r.puntuacion === recordActual.puntuacion && r.nombre === recordActual.nombre;
    if (esActual) fila.classList.add('actual');
    if (r.fecha) {
      const fecha = new Date(r.fecha);
      if (!isNaN(fecha)) fila.title = fecha.toLocaleString();
    }
    // textContent: el nombre lo escribe el usuario y no debe interpretarse como HTML
    [i + 1, r.nombre, r.puntuacion.toLocaleString(), r.lineas, r.mejorCombo].forEach(valor => {
      const celda = document.createElement('td');
      celda.textContent = String(valor);
      fila.appendChild(celda);
    });
    recordsCuerpoEl.appendChild(fila);
  });

  const stats = cargarStats();
  recordsHistoricoEl.textContent =
    `Mejor combo histórico: ${stats.mejorCombo} · Máximo de líneas: ${stats.maxLineas}`;
}

function mostrarInicio() {
  enInicio = true;
  recordActual = null;
  recordPendiente = false;
  overlay.classList.add('inicio');
  overlayTitle.textContent = 'TETRIS';
  overlayScore.textContent = 'Pulsa Jugar o Enter para empezar';
  recordsPartidaEl.textContent = '';
  recordsMensajeEl.textContent = 'Mejores puntuaciones';
  recordsFormEl.classList.add('hidden');
  recordsEl.classList.remove('hidden');
  restartBtn.textContent = 'Jugar';
  pintarTabla();
  overlay.classList.remove('hidden');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawGrid();
}

// Llamado desde endGame(): actualiza estadísticas históricas y muestra la tabla.
function mostrarRecordsGameOver() {
  const stats = cargarStats();
  stats.mejorCombo = Math.max(stats.mejorCombo, mejorCombo);
  stats.maxLineas = Math.max(stats.maxLineas, lines);
  escribirJSON(CLAVE_STATS, stats);

  overlay.classList.remove('inicio');
  restartBtn.textContent = 'Reiniciar';
  recordsPartidaEl.textContent = `Líneas: ${lines} · Mejor combo: ${mejorCombo}`;
  recordActual = null;
  recordPendiente = entraEnTop(score, cargarRecords());

  if (recordPendiente) {
    recordsMensajeEl.textContent = '';
    recordsNombreEl.value = cargarUltimoNombre();
    recordsFormEl.classList.remove('hidden');
    // Pequeño retardo para que una tecla mantenida (p. ej. Espacio) no escriba en el campo
    setTimeout(() => {
      if (recordPendiente) { recordsNombreEl.focus(); recordsNombreEl.select(); }
    }, 300);
  } else {
    recordsFormEl.classList.add('hidden');
    recordsMensajeEl.textContent = score > 0
      ? 'No has entrado en el top 5. ¡Inténtalo de nuevo!'
      : 'Sin puntos esta vez. ¡Inténtalo de nuevo!';
  }
  recordsEl.classList.remove('hidden');
  pintarTabla();
}

function guardarRecord() {
  if (!recordPendiente) return;
  const nombre = recordsNombreEl.value.trim().slice(0, MAX_NOMBRE) || 'Anónimo';
  const records = cargarRecords();
  recordActual = {
    nombre,
    puntuacion: score,
    lineas: lines,
    mejorCombo,
    fecha: new Date().toISOString(),
  };
  records.push(recordActual);
  records.sort((a, b) => b.puntuacion - a.puntuacion);
  escribirJSON(CLAVE_RECORDS, records.slice(0, MAX_RECORDS));
  try { localStorage.setItem(CLAVE_NOMBRE, nombre); } catch (e) {}

  recordPendiente = false;
  recordsNombreEl.blur();
  recordsFormEl.classList.add('hidden');
  const posicion = cargarRecords().findIndex(r => r.fecha === recordActual.fecha) + 1;
  recordsMensajeEl.textContent = posicion > 0
    ? `¡Nuevo récord! Puesto ${posicion} del top 5`
    : 'No se pudo guardar el récord';
  pintarTabla();
}

function borrarRecords() {
  if (!confirm('¿Borrar todos los records y estadísticas?')) return;
  try {
    localStorage.removeItem(CLAVE_RECORDS);
    localStorage.removeItem(CLAVE_STATS);
  } catch (e) {}
  recordActual = null;
  pintarTabla();
}

// Devuelve true si la tecla la gestionan los records y el juego no debe procesarla.
function teclaCapturadaPorRecords(e) {
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return true;
  if (enInicio) {
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      e.preventDefault();
      init();
    }
    return true;
  }
  return false;
}

recordsNombreEl.addEventListener('keydown', e => {
  if (e.repeat && e.key === ' ') { e.preventDefault(); return; }
  if (e.key === 'Enter') {
    e.preventDefault();
    guardarRecord();
  }
});
recordsGuardarBtn.addEventListener('click', guardarRecord);
recordsBorrarBtn.addEventListener('click', () => {
  borrarRecords();
  recordsBorrarBtn.blur();
});
// Evita que Espacio/Enter reactiven el botón con foco tras empezar una partida
restartBtn.addEventListener('click', () => restartBtn.blur());

mostrarInicio();
