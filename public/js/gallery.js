// The photo wall. All photos in a row share one height, every row ends flush with both edges, and every photo keeps its shape and its place in the order.
// The server puts the first photos into the page. "Show more" adds the rest, which waits in the page as a list.
import { openLarge } from './large-photo.js';
import { buildPictures } from './pictures.js';

const BATCH = 24; // photos per press on "Show more"

const wall = document.querySelector('.wall');
const title = wall.querySelector('.title');
const list = wall.querySelector('ul');
const button = document.getElementById('more');
const status = document.getElementById('status');
const waiting = JSON.parse(document.getElementById('more-photos').textContent);
const photos = [...list.children].map(readItem).concat(waiting); // all of them, in the order of the wall

const batches = []; // each batch is laid out by itself, so the rows above never move
let laidOutWidth = 0;

// Decides where the rows end. Every way to break the list is judged by how far its row heights lie from one common height,
// as a ratio, so that half and double count the same. A few common heights around the ideal one are tried and the calmest result wins.
// `titles` are the widths the title may take at the start of the first row. Later batches have none.
function breakRows(ratios, width, gap, ideal, titles) {
  const TITLE_ALONE = 0.6; // the price of a row with nothing but the title
  const distance = (height, target) => Math.log(height / target) ** 2;
  const count = ratios.length;
  let best = null;

  for (let step = -9; step <= 9; step++) {
    const target = ideal * 1.045 ** step;
    const tryRows = (start, room, use) => {
      let sum = 0;
      for (let end = start; end < count; end++) {
        sum += ratios[end];
        const height = (room - (end - start) * gap) / sum;
        use(end + 1, height);
        if (height < target * 0.45) break;
      }
    };

    // From the last photo to the first: the cheapest way to lay out everything from here on.
    const cost = Array(count + 1).fill(Infinity);
    const next = Array(count + 1);
    cost[count] = 0;
    for (let start = count - 1; start >= 0; start--) {
      tryRows(start, width, (end, height) => {
        const total = distance(height, target) + cost[end];
        if (total < cost[start]) {
          cost[start] = total;
          next[start] = { end, height };
        }
      });
    }

    const rows = [];
    let total = cost[0];
    let penalty = 0;
    let from = 0;
    if (titles) {
      let first = { cost: cost[0] + TITLE_ALONE, end: 0, height: titles[0].minHeight + gap, title: width };
      for (const option of titles) {
        tryRows(0, width - option.width - gap, (end, height) => {
          const sum = distance(height, target) + cost[end];
          if (height >= option.minHeight && sum < first.cost) first = { cost: sum, end, height, title: option.width };
        });
      }
      rows.push({ start: 0, ...first });
      from = first.end;
      total = first.cost;
      if (!first.end) penalty = TITLE_ALONE;
    }
    for (let start = from; start < count; start = next[start].end) rows.push({ start, ...next[start] });

    const score = ((total - penalty) / rows.length) * 5 + penalty + 6 * distance(target, ideal);
    if (!best || score < best.score) best = { score, rows };
  }
  return best.rows;
}

function layOut(firstBatch = 0) {
  const width = wall.clientWidth;
  if (width < 200) return; // hidden or squeezed for a moment: keep the rows as they are
  const style = getComputedStyle(wall);
  const setting = (name) => parseFloat(style.getPropertyValue(name));
  const snap = (value) => Math.round(value * devicePixelRatio) / devicePixelRatio;
  const place = (element, box) => {
    for (const [name, value] of Object.entries(box)) element.style.setProperty(`--${name}`, `${value}px`);
  };
  const gap = setting('--gap');
  const ideal = setting('--height') * setting('--size');

  let titles;
  if (firstBatch === 0) {
    wall.classList.remove('laid-out');
    const grow = setting('--grow');
    const minHeight = title.offsetHeight;
    const natural = title.offsetWidth;
    titles = Array.from({ length: grow ? 9 : 1 }, (_, i) => ({ width: snap(natural * (1 + (grow * i) / 8)), minHeight }));
  }

  for (let b = firstBatch; b < batches.length; b++) {
    const batch = batches[b];
    let y = b ? batches[b - 1].bottom : 0;
    for (const row of breakRows(batch.ratios, width, gap, ideal, b ? null : titles)) {
      const h = snap(row.height);
      let x = 0;
      if (row.title) {
        place(title, { x: 0, y, w: row.title, h });
        x = row.title + gap;
      }
      for (let i = row.start; i < row.end; i++) {
        const end = x + row.height * batch.ratios[i];
        place(batch.items[i], { x: snap(x), y, w: snap(end) - snap(x), h });
        x = end + gap;
      }
      y = snap(y + h + gap);
    }
    batch.bottom = y;
  }
  wall.style.setProperty('--all', `${batches.at(-1).bottom - gap}px`);
  wall.classList.add('laid-out');
  laidOutWidth = width;
}

function addBatch(items) {
  const ratios = items.map((item) => {
    const image = item.querySelector('img');
    return image.getAttribute('width') / image.getAttribute('height');
  });
  batches.push({ items, ratios });
  layOut(batches.length - 1);
  button.hidden = !waiting.length;
}

function readItem(item) {
  const link = item.querySelector('a');
  const image = item.querySelector('img');
  const { large, width, height } = link.dataset;
  return {
    src: image.getAttribute('src'),
    width: Number(image.getAttribute('width')),
    height: Number(image.getAttribute('height')),
    alt: image.alt,
    href: link.href,
    large: large && { src: large, width: Number(width), height: Number(height) },
  };
}

function createItem(photo) {
  const item = document.createElement('li');
  const link = document.createElement('a');
  const shot = document.createElement('span');
  const image = new Image(photo.width, photo.height);
  link.href = photo.href;
  shot.className = 'shot';
  image.loading = 'lazy';
  image.decoding = 'async';
  image.alt = photo.alt;
  image.src = photo.src;
  shot.append(image);
  link.append(shot);
  item.append(link);
  return item;
}

button.addEventListener('click', (event) => {
  const isNearEnd = waiting.length - BATCH < BATCH / 3; // a few last ones come along: alone they would make one huge row
  const items = waiting.splice(0, isNearEnd ? waiting.length : BATCH).map(createItem);
  list.append(...items);
  addBatch(items);
  for (const item of items) buildPictures(item);
  const shown = list.children.length;
  status.textContent = `${shown} of ${shown + waiting.length} photos`;
  const fromKeyboard = event.detail === 0;
  if (fromKeyboard || button.hidden) items[0].firstElementChild.focus({ preventScroll: true, focusVisible: fromKeyboard });
});

if (list.children.length) {
  addBatch([...list.children]);
  new ResizeObserver(() => { if (wall.clientWidth !== laidOutWidth) layOut(); }).observe(wall);
  document.fonts.ready.then(() => layOut());
  openLarge(list, photos);
}
