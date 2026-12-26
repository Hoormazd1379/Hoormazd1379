// The portrait falls into place on load, square by square, and comes loose under the mouse.
// Pressed, the same squares turn into the QR code. Pressed again, at any moment, they turn back.
import { drawCode, MODULE_COUNT, randomNumbers } from './qr-code.js';

const face = document.getElementById('face');
const canvas = document.getElementById('cubes');
const context = canvas.getContext('2d');
const box = document.getElementById('picture');
const button = document.getElementById('flip');
const status = document.getElementById('status');
const nameImage = document.getElementById('name');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const LABELS = ['Portrait of Hoormazd, smiling. Turn it into the QR code for hoormazd.io', 'QR code for hoormazd.io. Turn it back into the portrait'];
const QUIET_ZONE = 3; // empty modules around the code
const TURN_SECONDS = 1.6;
const GRAVITY = 780; // squares per second squared
const MAX_SPEED = 495;

// The portrait is drawn at several numbers of squares. Every screen takes the one whose squares are whole screen pixels.
const IDEAL_SIZE = 195;
const drawings = new Map(face.dataset.drawings.split(' ').map((url) => [Number(url.match(/(\d+)\.png/)[1]), url]));

// What a square is doing: it lies in place, falls into place, falls out, or waits above the picture.
const AT_REST = 0;
const FALLING_IN = 1;
const FALLING_OUT = 2;
const WAITING = 3;

let drawing = face; // the drawing in use
let faceSize; // its squares per side
let faceSquares; // [x, y] of every black square in it
let columns; // squares across the canvas, which can be wider than the drawing
let rows;
let faceUnit; // screen pixels per square of the face
let codeUnit; // screen pixels per square of the code
let pixelRatio;

let total; // number of moving squares
let faceX, faceY, codeX, codeY; // where each one belongs, counted in squares of the face
let faceAxis, codeAxis, middleY; // what they turn around
let offset, speed, delay, state; // how far each one is from its place, and what it is doing
let firstInCell, nextInCell; // which squares lie in which cell

let progress = 0; // 0 is the face, 1 is the code
let goal = 0;
let turnSpeed = 0;
let frame = 0;
let lastTime = 0;
let touched = false;
let opening = false;
let random;

const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (from, to, t) => from + (to - from) * t;
const isBesideWords = () => getComputedStyle(box).position === 'absolute';

// Sizes ----------------------------------------------------------------------

function chooseDrawing() {
  pixelRatio = Math.min(3, devicePixelRatio || 1);
  const wide = face.getBoundingClientRect().width * pixelRatio;
  let best = { score: Infinity, size: IDEAL_SIZE, unit: wide / IDEAL_SIZE };
  for (const size of drawings.keys()) {
    const unit = Math.max(1, Math.round(wide / size));
    const misfit = Math.abs(Math.log((size * unit) / wide));
    const score = 90 * misfit + Math.abs(Math.log(size / IDEAL_SIZE));
    if (misfit < 0.012 && score < best.score) best = { score, size, unit };
  }
  return best;
}

async function loadDrawing() {
  const { size, unit } = chooseDrawing();
  if (size !== drawing.naturalWidth) {
    const image = new Image();
    image.src = drawings.get(size);
    try {
      await image.decode();
    } catch {
      useDrawing((face.getBoundingClientRect().width * pixelRatio) / drawing.naturalWidth);
      return;
    }
    if (chooseDrawing().size !== size) return loadDrawing(); // the window has changed meanwhile
    drawing = image;
  }
  useDrawing(unit);
}

function useDrawing(unit) {
  faceUnit = unit;
  faceSize = drawing.naturalWidth;
  faceSquares = [];
  const copy = document.createElement('canvas');
  copy.width = copy.height = faceSize;
  const pixels = copy.getContext('2d');
  pixels.drawImage(drawing, 0, 0);
  const { data } = pixels.getImageData(0, 0, faceSize, faceSize);
  for (let i = 0; i < faceSize * faceSize; i++) if (data[i * 4] < 128) faceSquares.push([i % faceSize, Math.floor(i / faceSize)]);
}

// With the head on the middle line, the shoulder can end before the screen does, at the edge of the photograph.
// That edge breaks up: more and more squares are missing towards it, and a few lie outside. The head is never touched.
const EDGE_DEPTH = 38;
const EDGE_REACH = 13;
function tearShoulder(freeColumns) {
  const reach = Math.min(EDGE_REACH, freeColumns);
  const taken = new Set(faceSquares.map(([x, y]) => y * 999 + x));
  const result = [];
  let wander = 0.5;
  const depth = Array.from({ length: faceSize }, () => (wander = clamp(wander + (random() - 0.5) * 0.6)));
  for (const [x, y] of faceSquares) {
    const nearEdge = x > faceSize - EDGE_DEPTH;
    const t = clamp(((x - faceSize + EDGE_DEPTH) / EDGE_DEPTH) * 1.12 + (depth[y] - 0.5) * 0.34 * nearEdge - Math.max(0, y - faceSize + 14) * 0.012);
    const chance = random();
    const right = random();
    const down = random();
    if (y < faceSize * 0.78 || chance >= 0.04 * t + 0.96 * t ** 1.7) {
      result.push([x, y]);
      continue;
    }
    const newX = x + 2 + Math.floor(right * 9);
    const newY = Math.min(faceSize - 1, y + Math.floor((down * down - 0.15) * 14));
    const key = newY * 999 + newX;
    if (down < 0.8 && random() < 0.24 && newX < faceSize + reach && !taken.has(key)) {
      taken.add(key);
      result.push([newX, newY]);
    }
  }
  return result;
}

// Beside the portrait the name is centred in the height: this moves it by less than a pixel onto whole screen pixels.
function alignName() {
  nameImage.style.top = '';
  if (!isBesideWords()) return;
  const top = nameImage.getBoundingClientRect().top * pixelRatio;
  nameImage.style.top = `${(Math.round(top) - top) / pixelRatio}px`;
}

function layOut() {
  random = randomNumbers(1379);
  const faceBox = face.getBoundingClientRect();
  const area = box.getBoundingClientRect();
  const cell = faceUnit / pixelRatio;
  const beside = isBesideWords();
  const gap = beside ? 0 : area.right - faceBox.right;
  const freeColumns = Math.floor(gap / cell);
  const isTorn = gap * pixelRatio > 0.5;
  const squares = isTorn ? tearShoulder(freeColumns) : faceSquares;
  columns = faceSize + (isTorn ? Math.min(EDGE_REACH, freeColumns) : 0);
  rows = Math.max(faceSize, Math.ceil(box.clientHeight / cell));

  // The free space for the code: beside the words, or the whole width.
  let leftEdge = area.left;
  if (beside) for (const element of document.querySelectorAll('.words, #name, .button, .logos')) leftEdge = Math.max(leftEdge, element.getBoundingClientRect().right + 8);
  const free = (beside ? faceBox.right : area.right) - leftEdge;
  const detail = chooseCodeSize(Math.min(free / cell, rows) * faceUnit);
  const code = drawCode(detail);

  const width = Math.round(faceSize * faceUnit);
  const height = Math.round(rows * faceUnit);
  const fullWidth = Math.round(columns * faceUnit);
  const middle = beside ? width - ((free / cell) * faceUnit) / 2 : (area.right - free / 2 - faceBox.left) * pixelRatio;
  const codeWidth = code.size * codeUnit;
  const left = Math.round(clamp(middle - codeWidth / 2, 0, width - (code.size + (beside ? 4 * detail : 0)) * codeUnit));
  const top = Math.round((height - codeWidth) / 2);
  const places = [];
  code.cells.forEach((dark, i) => {
    if (dark) places.push([(left + ((i % code.size) + 0.5) * codeUnit) / faceUnit - 0.5, (top + (Math.floor(i / code.size) + 0.5) * codeUnit) / faceUnit - 0.5]);
  });

  if (canvas.width !== fullWidth || canvas.height !== height) {
    canvas.width = fullWidth;
    canvas.height = height;
  }
  canvas.style.width = `${fullWidth / pixelRatio}px`;
  canvas.style.height = `${height / pixelRatio}px`;

  pairSquares(squares.map(([x, y]) => [x, y + rows - faceSize]), places);
  faceAxis = beside ? faceSquares.reduce((sum, [x]) => sum + x, 0) / faceSquares.length : middle / faceUnit - 0.5;
  codeAxis = (left + codeWidth / 2) / faceUnit - 0.5;
  middleY = (top + codeWidth / 2) / faceUnit - 0.5;
  offset = new Float32Array(total);
  speed = new Float32Array(total);
  delay = new Float32Array(total);
  state = new Uint8Array(total);
  indexCells();
}

// How many squares draw one module (4 shows the signature best) and how large they are: as close to --code as whole pixels allow.
function chooseCodeSize(room) {
  const share = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--code'));
  const target = faceSize * faceUnit * share;
  let detail = 3;
  let best = Infinity;
  codeUnit = 1;
  for (const candidate of [4, 3]) {
    const exact = target / MODULE_COUNT / candidate;
    for (const unit of [Math.floor(exact), Math.ceil(exact)]) {
      const misfit = Math.abs(Math.log((MODULE_COUNT * candidate * unit) / target)) + (candidate === 3 ? 0.05 : 0);
      if (unit && (MODULE_COUNT + QUIET_ZONE) * candidate * unit <= room && misfit < best) {
        best = misfit;
        detail = candidate;
        codeUnit = unit;
      }
    }
  }
  if (detail === 3 && codeUnit === 5) { // the same size in finer squares
    detail = 5;
    codeUnit = 3;
  }
  return detail;
}

// Gives every square of the face a place in the code, row by row. If the numbers differ, some share a place.
function pairSquares(faceList, codeList) {
  total = Math.max(faceList.length, codeList.length);
  const sortedBy = (list, rank) => list.map((item) => [rank(item), item]).sort((a, b) => a[0] - b[0]).map(([, item]) => item);
  const inRows = (list, direction) => {
    const ROW = 87;
    const byHeight = sortedBy(list, ([, y]) => y + random() * 0.9);
    const all = Array.from({ length: total }, (_, i) => byHeight[Math.floor((i * list.length) / total)]);
    const result = [];
    for (let i = 0; i < total; i += ROW) result.push(...sortedBy(all.slice(i, i + ROW), ([x]) => direction * x * 0.88 + random() * faceSize * 0.12));
    return result;
  };
  const from = inRows(faceList, 1);
  const to = inRows(codeList, -1);
  faceX = Float32Array.from(from, ([x]) => x);
  faceY = Float32Array.from(from, ([, y]) => y);
  codeX = Float32Array.from(to, ([x]) => x);
  codeY = Float32Array.from(to, ([, y]) => y);
}

function indexCells() {
  firstInCell = new Int32Array(columns * rows).fill(-1);
  nextInCell = new Int32Array(total).fill(-1);
  if (progress !== 0 && progress !== 1) return;
  for (let i = 0; i < total; i++) {
    const cell = progress ? Math.round(codeY[i]) * columns + Math.round(codeX[i]) : faceY[i] * columns + faceX[i];
    nextInCell[i] = firstInCell[cell];
    firstInCell[cell] = i;
  }
}

// Drawing --------------------------------------------------------------------

// The squares stand in space so that from the front they are the face and from the side the code.
// The view goes round by a quarter turn, the hair first.
function draw() {
  context.clearRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#000';
  for (let i = 0; i < total; i++) {
    if (state[i] === WAITING) continue;
    if (progress === 0) {
      const left = Math.round(faceX[i] * faceUnit);
      const y = faceY[i] + Math.round(offset[i]);
      const top = Math.round(y * faceUnit);
      context.fillRect(left, top, Math.round((faceX[i] + 1) * faceUnit) - left, Math.round((y + 1) * faceUnit) - top);
      continue;
    }
    let x = codeX[i];
    let y = codeY[i];
    let size = codeUnit;
    if (progress < 1) {
      const turn = smooth(clamp(progress * 1.6 - (0.6 * (faceY[i] - rows + faceSize)) / faceSize));
      const cos = Math.cos((turn * Math.PI) / 2);
      const sin = Math.sin((turn * Math.PI) / 2);
      const bend = 2 * sin * cos;
      const across = faceX[i] - faceAxis;
      const deep = codeX[i] - codeAxis;
      const perspective = (1 + ((deep * cos - across * sin) * bend) / 390) * (1 - 0.2 * bend);
      x = mix(faceAxis, codeAxis, turn) + (across * cos + deep * sin) * perspective;
      y = middleY + (mix(faceY[i], codeY[i], turn) - middleY) * perspective;
      size = Math.round(mix(faceUnit, codeUnit, clamp(turn * 1.6 - 0.6)));
    }
    const fall = Math.round((offset[i] * faceUnit) / size) * size;
    context.fillRect(Math.round((x + 0.5) * faceUnit - size / 2), Math.round((y + 0.5) * faceUnit - size / 2) + fall, size, size);
  }
}

function step(now) {
  const seconds = clamp((now - lastTime) / 1000, 0.001, 0.04);
  lastTime = now;
  if (progress !== goal) {
    const direction = Math.sign(goal - progress);
    turnSpeed += (direction - turnSpeed) * Math.min(1, seconds * 12);
    progress = clamp(progress + (turnSpeed * seconds) / TURN_SECONDS);
    if (Math.sign(turnSpeed) === direction && (goal - progress) * direction <= 0) {
      progress = goal;
      turnSpeed = 0;
      indexCells();
    }
  }
  const isMoving = moveSquares(seconds);
  draw();
  frame = isMoving || progress !== goal ? requestAnimationFrame(step) : 0;
}

function moveSquares(seconds) {
  let isMoving = false;
  for (let i = 0; i < total; i++) {
    if (state[i] === AT_REST) continue;
    isMoving = true;
    if (progress !== goal) { // loose squares join the turn
      if (state[i] === WAITING) {
        state[i] = FALLING_IN;
        speed[i] = 0;
      }
      offset[i] *= Math.exp(-seconds * 7);
      if (Math.abs(offset[i]) < 0.5) offset[i] = state[i] = AT_REST;
      continue;
    }
    const home = progress ? codeY[i] : faceY[i];
    if (state[i] === WAITING) {
      delay[i] -= seconds;
      if (delay[i] <= 0) {
        state[i] = FALLING_IN;
        offset[i] = -1 - home;
      }
      continue;
    }
    speed[i] = Math.min(speed[i] + GRAVITY * seconds, MAX_SPEED);
    offset[i] += speed[i] * seconds;
    if (state[i] === FALLING_IN && offset[i] >= 0) offset[i] = state[i] = AT_REST;
    if (state[i] === FALLING_OUT && home + offset[i] > rows) {
      state[i] = WAITING;
      speed[i] = 90;
      delay[i] = 0.1 + random() * 0.5;
    }
  }
  return isMoving;
}

function animate() {
  if (frame) return;
  lastTime = performance.now();
  frame = requestAnimationFrame(step);
}

// Input ----------------------------------------------------------------------

function flip() {
  touched = true;
  goal = goal ? 0 : 1;
  button.setAttribute('aria-label', LABELS[goal]);
  status.textContent = goal ? 'QR code for hoormazd.io' : 'Portrait';
  if (!reducedMotion.matches) return animate();
  progress = goal;
  turnSpeed = 0;
  state.fill(AT_REST);
  offset.fill(0);
  indexCells();
  draw();
}

// A mouse knocks squares loose: they drop out of the picture and fall back in from the top.
function knock(event) {
  if (event.pointerType !== 'mouse' || reducedMotion.matches || opening || progress !== goal) return;
  const area = canvas.getBoundingClientRect();
  const mouseX = Math.floor(((event.clientX - area.left) / area.width) * columns);
  const mouseY = Math.floor(((event.clientY - area.top) / area.height) * rows);
  const reach = progress ? 5 : 11; // radius squared
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const x = mouseX + dx;
      const y = mouseY + dy;
      if (dx * dx + dy * dy > reach || x < 0 || x >= columns || y < 0 || y >= rows) continue;
      for (let i = firstInCell[y * columns + x]; i >= 0; i = nextInCell[i]) {
        if (state[i] !== AT_REST) continue;
        state[i] = FALLING_OUT;
        speed[i] = 30;
      }
    }
  }
  animate();
}

// Under five seconds: the portrait falls into place, a few late squares follow, the head turns a little and back. Then it rests.
function playOpening() {
  opening = true;
  for (let i = 0; i < total; i++) {
    state[i] = WAITING;
    speed[i] = 195;
    delay[i] = ((rows - faceY[i]) / rows) * 0.3 + random() * 0.42;
  }
  animate();
  setTimeout(() => { opening = false; }, 1500);

  const isIdle = () => !touched && !reducedMotion.matches && progress === goal;
  for (let late = 0; late < 12; late++) {
    setTimeout(() => {
      const i = Math.floor(random() * total);
      if (!isIdle() || state[i] !== AT_REST) return;
      state[i] = FALLING_IN;
      offset[i] = -1 - faceY[i];
      speed[i] = 60;
      animate();
    }, 1700 + late * 90);
  }
  setTimeout(() => {
    if (!isIdle()) return;
    goal = 0.22;
    animate();
    setTimeout(() => {
      if (touched) return;
      goal = 0;
      animate();
    }, 620);
  }, 3400);
}

async function redraw() {
  await loadDrawing();
  alignName();
  layOut();
  draw();
}

function watchSize() {
  const measure = () => [box.clientWidth, box.clientHeight, face.clientWidth, devicePixelRatio].join();
  let size = measure();
  const check = () => {
    const now = measure();
    if (now === size) return alignName();
    size = now;
    opening = false;
    redraw();
  };
  const observer = new ResizeObserver(check);
  observer.observe(box);
  observer.observe(document.querySelector('.words'));
  addEventListener('resize', check); // also when the window moves to a sharper screen
}

async function start() {
  await redraw();
  box.classList.add('live');
  button.setAttribute('aria-label', LABELS[0]);
  if (!reducedMotion.matches) playOpening();
  button.addEventListener('click', flip);
  button.addEventListener('pointermove', knock);
  watchSize();
}

// Safari on iPhones only shows a link as pressed when something listens for touches.
addEventListener('touchstart', () => {}, { passive: true });

if (face.complete && face.naturalWidth) start();
else face.addEventListener('load', start, { once: true });
