// Falling squares build every picture once, when it scrolls into view. Then the real picture comes through and stays.
// All of it takes about two thirds of a second, and everything slow has happened before the picture is in view.

const INK = 0xff000000; // colours as the canvas stores them: alpha, blue, green, red
const PAPER = 0xfff7f7f7;
const PIXEL_RATIO = Math.max(1, Math.min(3, devicePixelRatio || 1));
const SQUARE = Math.max(1, Math.round((innerWidth < 700 ? 1.5 : 2) * PIXEL_RATIO - 0.01)) / PIXEL_RATIO; // whole screen pixels
const OPEN_SECONDS = 0.25; // how long the squares take to open onto the picture
export const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]; // the order in which squares open onto the picture

export const whenLoaded = (image) => (image.complete && image.naturalWidth
  ? Promise.resolve()
  : new Promise((resolve) => { image.addEventListener('load', resolve, { once: true }); }));

// The pixels of an image at any size, cropped as object-fit: cover does.
export function readPixels(image, width = image.naturalWidth, height = image.naturalHeight) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  const zoom = Math.max(width / image.naturalWidth, height / image.naturalHeight);
  const wide = image.naturalWidth * zoom;
  const high = image.naturalHeight * zoom;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, (width - wide) / 2, (height - high) / 2, wide, high);
  return context.getImageData(0, 0, width, height).data;
}

// Atkinson dithering. Returns 1 for every black square. The darkest and the brightest 3% become plain black and white.
export function dither(pixels, width, height) {
  const count = width * height;
  const light = new Float32Array(count + 2 * width + 2);
  const histogram = new Uint32Array(1025);
  const black = new Uint8Array(count);
  for (let i = 0, p = 0; i < count; i++, p += 4) {
    light[i] = pixels[p] * 0.3 + pixels[p + 1] * 0.59 + pixels[p + 2] * 0.11;
    histogram[Math.floor(light[i] * 4)]++;
  }
  const percentile = (share) => {
    const rank = Math.floor(count * share);
    let below = 0;
    let bin = 0;
    while (below + histogram[bin] <= rank) below += histogram[bin++];
    return light.subarray(0, count).filter((value) => Math.floor(value * 4) === bin).sort()[rank - below];
  };
  const low = percentile(0.03);
  const range = Math.max(low + 1, percentile(0.97)) - low;
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i++) {
      const value = (light[i] - low) / range;
      const white = value > 0.5;
      const error = ((value - white) / 8) * range;
      black[i] = white ? 0 : 1;
      if (x + 1 < width) {
        light[i + 1] += error;
        light[i + width + 1] += error;
      }
      if (x + 2 < width) light[i + 2] += error;
      if (x) light[i + width - 1] += error;
      light[i + width] += error;
      light[i + 2 * width] += error;
    }
  }
  return black;
}

// Prepares a picture in steps, one per frame, so that no frame has to do it all. Returns the function that plays it.
function* prepare(shot) {
  const image = shot.firstElementChild;
  const isDrawing = 'light' in shot.dataset; // white squares on black, already in squares
  const box = shot.getBoundingClientRect();
  const width = isDrawing ? image.naturalWidth : Math.ceil(box.width / SQUARE) + 1;
  const height = isDrawing ? image.naturalHeight : Math.ceil(box.height / SQUARE) + 1;
  const left = Math.round(box.left) - box.left;
  const top = Math.round(box.top + scrollY) - box.top - scrollY;
  const source = readPixels(image, width, height);
  yield;

  const falls = isDrawing ? Uint8Array.from({ length: width * height }, (_, i) => source[i * 4] > 128) : dither(source, width, height);
  yield;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.className = 'pixels';
  canvas.setAttribute('aria-hidden', 'true');
  if (!isDrawing) Object.assign(canvas.style, { width: `${width * SQUARE}px`, height: `${height * SQUARE}px`, left: `${left}px`, top: `${top}px` });
  const context = canvas.getContext('2d');
  const frameImage = context.createImageData(width, height);
  const pixels = new Uint32Array(frameImage.data.buffer);
  const [ink, ground] = isDrawing ? [PAPER, INK] : [INK, PAPER];
  const settled = new Uint32Array(width * height).fill(ground);

  // The falling squares in plain lists: where each one belongs, where it is, its speed, and how long it still waits.
  let falling = falls.reduce((sum, value) => sum + value, 0);
  const place = new Uint32Array(falling);
  const now = new Float32Array(falling);
  const speed = new Float32Array(falling).fill(height * 1.5);
  const wait = new Float32Array(falling);
  for (let i = 0, square = 0; i < width * height; i++) {
    if (!falls[i]) continue;
    place[square] = i;
    now[square] = -2 - Math.random() * 8;
    wait[square++] = ((height - Math.floor(i / width)) / height) * 0.12 + Math.random() * 0.16;
  }

  const fall = (seconds) => {
    pixels.set(settled);
    let left = 0;
    for (let square = 0; square < falling; square++) {
      const i = place[square];
      const row = Math.floor(i / width);
      const delay = wait[square] - seconds;
      let y = now[square];
      let velocity = speed[square];
      if (delay <= 0) {
        velocity += height * 16 * seconds;
        y += velocity * seconds;
        if (y >= row) {
          settled[i] = pixels[i] = ink;
          continue;
        }
        const drawnRow = Math.round(y);
        if (drawnRow >= 0) pixels[(drawnRow - row) * width + i] = ink;
      }
      place[left] = i; // still on its way: it moves up in the lists
      now[left] = y;
      speed[left] = velocity;
      wait[left++] = delay;
    }
    falling = left;
  };

  const finish = () => {
    shot.classList.remove('waiting');
    canvas.remove();
    shot.play = null; // lets go of the squares
    shot.dispatchEvent(new Event('built'));
    outOfSight.unobserve(shot);
  };

  let last;
  let sinceBuilt = 0;
  const step = (time) => {
    if (shot.isAway) return finish();
    const seconds = Math.min(0.04, Math.max(0, (time - last) / 1000));
    last = time;
    if (falling) fall(seconds);
    if (!falling) {
      if (isDrawing) return finish();
      shot.classList.remove('waiting');
      sinceBuilt += seconds;
      const open = (sinceBuilt / OPEN_SECONDS) * 16; // one square after the other opens onto the picture
      if (open >= 16) return finish();
      for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i++) if (BAYER[(y & 3) * 4 + (x & 3)] < open) pixels[i] = 0;
      }
    }
    context.putImageData(frameImage, 0, 0);
    return requestAnimationFrame(step);
  };
  return () => {
    if (Math.abs(shot.clientWidth - box.width) > 1) return finish(); // the window has changed since: just show the picture
    shot.append(canvas);
    shot.isAway = false;
    outOfSight.observe(shot);
    last = performance.now();
    step(last);
  };
}

// A picture that scrolls out of sight is simply there when it comes back.
const outOfSight = new IntersectionObserver((entries) => {
  for (const entry of entries) entry.target.isAway = !entry.isIntersecting;
});

// One step of one picture per frame, so that a whole row does not stop the scrolling.
const queue = [];
function work() {
  if (queue[0]()) queue.shift();
  if (queue.length) requestAnimationFrame(work);
}
function enqueue(shot) {
  let steps;
  queue.push(() => {
    try {
      steps ??= prepare(shot);
      const { done, value } = steps.next();
      if (done) {
        shot.play = value;
        if (shot.isWanted) shot.play();
      }
      return done;
    } catch {
      shot.classList.remove('waiting');
      return true;
    }
  });
  if (queue.length === 1) requestAnimationFrame(work);
}

// A little before a picture comes into view it is loaded and prepared.
const near = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    near.unobserve(target);
    const image = target.firstElementChild;
    image.loading = 'eager';
    whenLoaded(image).then(() => image.decode()).catch(() => {}).then(() => enqueue(target));
  }
}, { rootMargin: '100% 0px' });

const inSight = new IntersectionObserver((entries) => {
  for (const { isIntersecting, target } of entries) {
    if (!isIntersecting) continue;
    inSight.unobserve(target);
    target.isWanted = true;
    target.play?.();
  }
}, { threshold: 0.1 });

export function buildPictures(root) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  for (const shot of root.querySelectorAll('.shot')) {
    const image = shot.firstElementChild;
    if (image.complete && !image.naturalWidth) continue; // it has already failed: its words show
    shot.classList.add('waiting');
    image.addEventListener('error', () => shot.classList.remove('waiting'));
    near.observe(shot);
    inSight.observe(shot);
  }
}
