// The letters SK turn into a picture from the game, the way the portrait on Home turns into the QR code: the same squares
// go round by a quarter turn, then the painted picture comes through. By themselves they show it twice and end as
// letters. A press stops that, and from then on every press turns them.
import { BAYER, dither, readPixels, whenLoaded } from './pictures.js';

const LABELS = ['The letters SK. Turn them into a picture from the game', 'A city gate at night between two bowls of fire, painted. Turn it back into the letters SK'];
const TURN_SECONDS = 1.3;
const OPEN_SECONDS = 0.5;
const GLIMPSES = 2; // how often the picture shows by itself
const LETTERS_STAY = 900; // milliseconds between two turns
const PICTURE_STAYS = 1200;
const COLUMNS = 200; // about how many squares the picture is wide

const drawing = document.getElementById('sk');
const shot = drawing.querySelector('.shot');
const letters = shot.firstElementChild;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

const button = document.createElement('button');
const picture = new Image();
const canvas = document.createElement('canvas');
const context = canvas.getContext('2d');
const cells = document.createElement('canvas'); // the picture with one pixel per square

let goal = 0; // 0 is the letters, 1 is the picture
let turned = 0; // how far the squares are on their way
let opened = 0; // how far the painted picture has come through
let glimpses = GLIMPSES;
let inView = false;
let touched = false;
let timer = 0;
let frame = 0;
let lastTime = 0;
let scene;

const clamp = (value) => Math.max(0, Math.min(1, value));
const smooth = (t) => t * t * (3 - 2 * t);
const mix = (from, to, t) => from + (to - from) * t;

// Every square of the letters gets a place in the picture, row by row. If the numbers differ, some share a place.
function layOut() {
  const ratio = Math.min(3, devicePixelRatio || 1);
  const box = drawing.getBoundingClientRect();
  const width = Math.round(box.width * ratio);
  const height = Math.round(box.height * ratio);
  const letterSize = width / letters.naturalWidth;
  const size = Math.max(1, Math.round(width / COLUMNS));
  const columns = Math.ceil(width / size);
  const rows = Math.ceil(height / size);
  const ink = readPixels(letters);
  const black = dither(readPixels(picture, columns, rows), columns, rows);

  const from = [];
  for (let i = 0; i < ink.length / 4; i++) if (ink[i * 4] > 128) from.push([((i % letters.naturalWidth) + 0.5) * letterSize, (Math.floor(i / letters.naturalWidth) + 0.5) * letterSize]);
  const to = [];
  for (let i = 0; i < columns * rows; i++) if (!black[i]) to.push([((i % columns) + 0.5) * size, (Math.floor(i / columns) + 0.5) * size]);

  const total = Math.max(from.length, to.length);
  const inRows = (list, direction) => {
    const row = Math.ceil(total / 90);
    const byHeight = list.map((point) => [point[1] + Math.random() * letterSize, point]).sort((a, b) => a[0] - b[0]);
    const all = Array.from({ length: total }, (_, i) => byHeight[Math.floor((i * list.length) / total)][1]);
    const result = [];
    for (let i = 0; i < total; i += row) {
      result.push(...all.slice(i, i + row).map((point) => [direction * point[0] + Math.random() * width * 0.12, point]).sort((a, b) => a[0] - b[0]).map(([, point]) => point));
    }
    return Float32Array.from(result.flat());
  };
  canvas.width = width;
  canvas.height = height;
  cells.width = columns;
  cells.height = rows;
  scene = { width, height, letterSize, size, columns, rows, black, total, from: inRows(from, 1), to: inRows(to, -1) };
}

// While the painted picture comes through: more and more squares are left out. One small image, enlarged, because
// drawing every square by itself is far too slow in Safari.
function drawOpening() {
  const { width, height, size, columns, rows, black } = scene;
  const small = cells.getContext('2d');
  const image = small.createImageData(columns, rows);
  const pixels = new Uint32Array(image.data.buffer);
  for (let i = 0; i < pixels.length; i++) {
    const threshold = BAYER[(Math.floor(i / columns) & 3) * 4 + ((i % columns) & 3)];
    if (threshold >= opened * 16) pixels[i] = black[i] ? 0xff000000 : 0xfff7f7f7;
  }
  small.putImageData(image, 0, 0);
  context.clearRect(0, 0, width, height);
  context.imageSmoothingEnabled = false;
  context.drawImage(cells, 0, 0, columns * size, rows * size);
}

function draw() {
  if (turned === 1) return drawOpening();
  const { width, height, letterSize, size, total, from, to } = scene;
  context.fillStyle = '#000';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#f7f7f7';
  for (let i = 0; i < total * 2; i += 2) {
    const turn = smooth(clamp(turned * 1.6 - (0.6 * from[i + 1]) / height));
    const cos = Math.cos((turn * Math.PI) / 2);
    const sin = Math.sin((turn * Math.PI) / 2);
    const bend = 2 * sin * cos;
    const across = from[i] - width / 2;
    const deep = to[i] - width / 2;
    const perspective = (1 + ((deep * cos - across * sin) * bend) / (2 * width)) * (1 - 0.2 * bend);
    const x = width / 2 + (across * cos + deep * sin) * perspective;
    const y = height / 2 + (mix(from[i + 1], to[i + 1], turn) - height / 2) * perspective;
    const side = Math.round(mix(letterSize, size, clamp(turn * 1.6 - 0.6)));
    context.fillRect(Math.round(x - side / 2), Math.round(y - side / 2), side, side);
  }
}

// At rest the canvas is empty and the real drawing or picture shows.
function rest() {
  cancelAnimationFrame(frame);
  frame = 0;
  turned = opened = goal;
  canvas.width = 0;
  drawing.classList.toggle('turned', goal === 1);
  drawing.classList.toggle('open', goal === 1);
  tease();
}

function step(now) {
  const seconds = Math.min(0.04, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  if (goal && turned < 1) turned = clamp(turned + seconds / TURN_SECONDS);
  else if (goal) opened = clamp(opened + seconds / OPEN_SECONDS);
  else if (opened > 0) opened = clamp(opened - seconds / OPEN_SECONDS);
  else turned = clamp(turned - seconds / TURN_SECONDS);
  if (turned === goal && opened === goal) return rest();
  draw();
  drawing.classList.add('turned');
  drawing.classList.toggle('open', turned === 1); // the painted picture only stands behind the squares while they open
  frame = requestAnimationFrame(step);
}

function turn() {
  goal = goal ? 0 : 1;
  button.setAttribute('aria-label', LABELS[goal]);
  if (reducedMotion.matches) return rest();
  if (frame) return; // already moving: it changes direction
  layOut();
  lastTime = performance.now();
  frame = requestAnimationFrame(step);
}

// Plans the next turn, as long as the drawing is in view, nobody has pressed it and there are glimpses left.
function tease() {
  clearTimeout(timer);
  if (touched || !inView || frame || (!goal && !glimpses)) return;
  timer = setTimeout(() => {
    if (!goal) glimpses--;
    turn();
  }, goal ? PICTURE_STAYS : LETTERS_STAY);
}

async function start() {
  picture.src = drawing.dataset.picture;
  picture.alt = '';
  canvas.className = 'pixels';
  await Promise.all([picture.decode(), whenLoaded(letters)]);
  button.type = 'button';
  button.setAttribute('aria-label', LABELS[0]);
  button.append(picture, canvas);
  button.addEventListener('click', () => {
    touched = true;
    clearTimeout(timer);
    turn();
  });
  let width = innerWidth;
  addEventListener('resize', () => { // on phones the address bar changes only the height
    if (frame && innerWidth !== width) rest();
    width = innerWidth;
  });
  drawing.append(button);
  if (reducedMotion.matches) return;
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    tease();
  }, { threshold: 0.7 }).observe(drawing);
}

// The picture is only fetched when the letters are near, and the button comes once they have fallen into place.
const near = new IntersectionObserver(([entry]) => {
  if (!entry.isIntersecting) return;
  near.disconnect();
  if (!shot.classList.contains('waiting')) start().catch(() => {}); // they already stand there
  else shot.addEventListener('built', () => start().catch(() => {}), { once: true });
}, { rootMargin: '300px' });
near.observe(drawing);
