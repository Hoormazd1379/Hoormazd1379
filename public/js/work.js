// The word Homarjo loses squares at its lower edge. They fall and pile up on the black block below:
// that pile is the block's torn top.
import './gallery.js';
import './project-sk.js';
import { buildPictures, readPixels, whenLoaded } from './pictures.js';

const INK = '#000';
const PAPER = '#f7f7f7';
const GRAVITY = 307; // squares per second squared
const MAX_SPEED = 347;
const SPREAD = 19; // squares a crumb can drift sideways

const word = document.getElementById('word');
const block = document.getElementById('block');
const canvas = document.getElementById('crumbs');
const context = canvas.getContext('2d');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

let hasPlayed = false;
let frame = 0;

function crumble() {
  cancelAnimationFrame(frame);
  const box = word.getBoundingClientRect();
  const section = canvas.parentElement.getBoundingClientRect();
  const square = box.width / word.naturalWidth;
  const wordColumn = Math.ceil((box.left - section.left) / square);
  const columns = Math.ceil(section.width / square) + 1;
  const rows = Math.round((block.getBoundingClientRect().top - box.top) / square);
  canvas.width = columns;
  canvas.height = rows + 1;
  Object.assign(canvas.style, {
    display: 'block',
    width: `${columns * square}px`,
    height: `${(rows + 1) * square}px`,
    left: `${box.left - section.left - wordColumn * square}px`,
    top: `${box.top - section.top}px`,
  });

  const crumbs = chooseCrumbs(wordColumn);
  pile(crumbs, columns, rows);

  const paint = () => {
    context.clearRect(0, 0, columns, rows + 1);
    context.fillStyle = PAPER;
    for (const crumb of crumbs) if (crumb.isLoose) context.fillRect(crumb.x, crumb.y, 1, 1);
    context.fillStyle = INK;
    context.fillRect(0, rows, columns, 1);
    for (const crumb of crumbs) {
      if (!crumb.isLoose) continue;
      const way = Math.min(1, (crumb.now - crumb.y) / (crumb.endY - crumb.y));
      context.fillRect(Math.round(crumb.x + (crumb.endX - crumb.x) * way), Math.round(crumb.now), 1, 1);
    }
  };

  if (reducedMotion || hasPlayed) {
    for (const crumb of crumbs) {
      crumb.isLoose = true;
      crumb.now = crumb.endY;
    }
    paint();
    return;
  }

  hasPlayed = true;
  let last = performance.now();
  const step = (time) => {
    const seconds = Math.min(0.04, (time - last) / 1000);
    last = time;
    let isFalling = false;
    for (const crumb of crumbs) {
      if (crumb.now >= crumb.endY) continue;
      isFalling = true;
      crumb.wait -= seconds;
      if (crumb.wait > 0) continue;
      crumb.isLoose = true;
      crumb.speed = Math.min(MAX_SPEED, crumb.speed + GRAVITY * seconds);
      crumb.now = Math.min(crumb.endY, crumb.now + crumb.speed * seconds);
    }
    paint();
    frame = isFalling ? requestAnimationFrame(step) : 0;
  };
  frame = requestAnimationFrame(step);
}

let seed;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

// More and more squares come loose towards the line the letters stand on.
function chooseCrumbs(wordColumn) {
  seed = 11;
  const width = word.naturalWidth;
  const height = word.naturalHeight;
  const pixels = readPixels(word);
  const baseline = Math.round(height * 0.77);
  const crumbs = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (pixels[(y * width + x) * 4 + 3] <= 128) continue;
      const depth = Math.max(0, Math.min(1, (y / baseline - 0.5) / 0.5));
      if (random() < 0.05 * depth + 0.42 * depth ** 3) {
        crumbs.push({ x: x + wordColumn, y, now: y, speed: 0, isLoose: false, wait: random() * 0.75 + (1 - y / height) * 0.5 });
      }
    }
  }
  return crumbs.sort((a, b) => a.wait - b.wait);
}

// Finds where every crumb ends: it rolls down the pile until it lies still.
function pile(crumbs, columns, rows) {
  const heap = new Uint16Array(columns);
  for (const crumb of crumbs) {
    let x = Math.max(0, Math.min(columns - 1, crumb.x + Math.round((random() - 0.5) * SPREAD)));
    for (let i = 0; i < 40; i++) {
      const left = heap[x - 1] ?? 99;
      const right = heap[x + 1] ?? 99;
      if (Math.min(left, right) >= heap[x]) break;
      x += left < right || (left === right && random() < 0.5) ? -1 : 1;
    }
    crumb.endX = x;
    crumb.endY = rows - 1 - heap[x]++;
  }
}

buildPictures(document);

whenLoaded(word).then(crumble);
document.fonts.ready.then(() => { if (hasPlayed && !frame) crumble(); });

let width = innerWidth;
let timer;
addEventListener('resize', () => {
  if (innerWidth === width) return;
  width = innerWidth;
  clearTimeout(timer);
  timer = setTimeout(() => whenLoaded(word).then(crumble), 80);
});
