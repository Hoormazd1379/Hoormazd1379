// Draws the last year on GitHub as squares that fall and pile up: activity-light.svg and activity-dark.svg.
// GITHUB_TOKEN=... node activity.mjs [folder]
import { fileURLToPath } from 'node:url';
import { ask, save } from './github.mjs';
import { write } from './letters.mjs';

const THEMES = {
  light: { block: '#000', text: '#f7f7f7', quiet: '#bdbdbd' },
  dark: { block: '#f7f7f7', text: '#000', quiet: '#5c5c5c' },
};
const SQUARE = 7, COLUMNS = 120, WEEK = 2;      // px, squares across, squares per week
const EDGE = 3;                                 // px left and right of the squares: 846 in all, the width of a README on a profile
const HIGHEST = 30, LOWEST = 6;                 // squares above the block, at most and at least
const BLOCK = 128, DOT = 3, MARGIN = 24;        // px: the block, one dot of its letters, the space around them
const FALLING = 60;                             // the newest squares fall into place, the others already lie there

// The calendar ---------------------------------------------------------------

const QUERY = `query ($login: String!) {
  user(login: $login) { contributionsCollection { contributionCalendar {
    totalContributions
    weeks { contributionDays { date contributionCount } }
  } } }
}`;

// A whole year of days without a gap, whose counts add up to the total. Anything else is not drawn.
export function check(calendar) {
  const weeks = calendar?.weeks?.map(week => week.contributionDays);
  if (!weeks || weeks.length < 52 || weeks.length > 54) throw new Error('The calendar is not a year long');
  let previous, total = 0;
  for (const { date, contributionCount: count } of weeks.flat()) {
    const day = Date.parse(`${date}T00:00:00Z`);
    if (Number.isNaN(day) || (previous && day - previous !== 864e5)) throw new Error('The calendar has a gap');
    if (!Number.isSafeInteger(count) || count < 0) throw new Error('The calendar has a wrong count');
    previous = day;
    total += count;
  }
  if (total !== calendar.totalContributions) throw new Error('The calendar does not add up');
  return { weeks, total };
}

// The heaps ------------------------------------------------------------------

// The same day always throws its squares the same way.
function random(text) {
  let seed = 2166136261;
  for (const letter of text) seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

// Every square falls on its own week and rolls down until it lies still.
function pile(weeks, worth) {
  const heights = Array(COLUMNS).fill(0), squares = [];
  const first = COLUMNS - 1 - weeks.length * WEEK;
  let sum = 0;
  weeks.forEach((days, week) => days.forEach(({ date, contributionCount }) => {
    const rnd = random(date);
    sum += contributionCount;
    while (squares.length < Math.ceil(sum / worth)) {
      let x = first + week * WEEK + Math.floor(rnd() * WEEK);
      const hold = 1 + Math.floor(rnd() * 3);   // how steep a side it can lie on
      for (;;) {
        const left = heights[x - 1] ?? Infinity, right = heights[x + 1] ?? Infinity;
        if (Math.min(left, right) > heights[x] - hold) break;
        x += left < right || (left === right && rnd() < 0.5) ? -1 : 1;
      }
      squares.push({ x, y: heights[x]++ });
    }
  }));
  return { squares, highest: Math.max(...heights), first };
}

// One square is one contribution. In a very busy year it stands for 2, 5, 10, 20 and so on.
function fit(weeks) {
  for (let ten = 1; ; ten *= 10) for (const step of [1, 2, 5]) {
    const heap = pile(weeks, step * ten);
    if (heap.highest <= HIGHEST) return { ...heap, worth: step * ten };
  }
}

// The picture ----------------------------------------------------------------

const MONTHS = { '01': 'Jan', '04': 'Apr', '07': 'Jul', 10: 'Oct' };

export function draw({ weeks, total }, theme) {
  const { block, text, quiet } = THEMES[theme];
  const { squares, highest, first, worth } = fit(weeks);
  const width = COLUMNS * SQUARE + 2 * EDGE, ground = (Math.max(highest, LOWEST) + 1) * SQUARE, height = ground + BLOCK;

  // The block with the squares that lie on it, as one shape.
  const shape = lying => {
    const heights = Array(COLUMNS).fill(0);
    for (const { x } of lying) heights[x]++;
    let path = `M0 ${height}V${ground}`;
    heights.forEach((h, x) => { if (h !== heights[x - 1]) path += `H${EDGE + x * SQUARE}V${ground - h * SQUARE}`; });
    return `${path}H${width - EDGE}V${ground}H${width}V${height}z`;
  };
  const newest = squares.slice(-FALLING);
  const landed = (0.4 + newest.length * 0.025 + 0.8).toFixed(2);
  const falling = newest.map(({ x, y }, i) => {
    const top = ground - (y + 1) * SQUARE, seconds = Math.sqrt(top / 500).toFixed(2), wait = (0.4 + i * 0.025).toFixed(2);
    return `<path d="M${EDGE + x * SQUARE} ${top}h${SQUARE}v${SQUARE}h-${SQUARE}z" style="--from:-${top + SQUARE}px;animation-duration:${seconds}s;animation-delay:${wait}s"/>`;
  });

  let months = '', free = 0;
  weeks.forEach((days, week) => {
    const start = days.find(({ date }) => date.endsWith('-01')), name = MONTHS[start?.date.slice(5, 7)];
    if (!name) return;
    const { path, right } = write(name, Math.max(MARGIN, EDGE + (first + week * WEEK) * SQUARE), ground + MARGIN, DOT);
    if (right > width - MARGIN) return;
    months += path;
  });
  const legend = worth === 1 ? 'Every square is one contribution' : `Every square is ${worth} contributions`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title">
<title id="title">My last year on GitHub: ${total.toLocaleString('en')} ${total === 1 ? 'contribution' : 'contributions'}, piled up week by week</title>
<style>
path { shape-rendering: crispEdges }
@media (prefers-reduced-motion: no-preference) {
  .new path { animation: fall 1s cubic-bezier(.4, 0, 1, 1) backwards }
  .all { animation: show 1ms ${landed}s backwards }
}
@keyframes fall { from { transform: translateY(var(--from)) } }
@keyframes show { from { visibility: hidden } }
</style>
<path fill="${block}" d="${shape(squares.slice(0, -FALLING))}"/>
<g class="new" fill="${block}">
${falling.join('\n')}
</g>
<path class="all" fill="${block}" d="${shape(squares)}"/>
<path fill="${quiet}" d="${months}"/>
<path fill="${text}" d="${write(legend, MARGIN, ground + 78, DOT).path}"/>
</svg>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const calendar = check((await ask(QUERY))?.contributionsCollection?.contributionCalendar);
  await save(process.argv[2] ?? '.', 'activity', theme => draw(calendar, theme));
}
