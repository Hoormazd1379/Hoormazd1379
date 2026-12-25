// Draws the languages of the public repositories as one bar of squares: languages-light.svg and languages-dark.svg.
// GITHUB_TOKEN=... node languages.mjs [folder]
import { fileURLToPath } from 'node:url';
import { ask, save } from './github.mjs';
import { canWrite, write } from './letters.mjs';

// Mostly other people's code: course templates, copies of libraries, saved web pages, bought game assets.
const SKIP = ['Ancient_Temple', 'ExpEval2022', 'InfoRet-Final-Project', 'IRProjectResit', 'SA1GRP1CSS', 'pintos'];
const TOGETHER = { SCSS: 'CSS', Sass: 'CSS', Less: 'CSS', EJS: 'HTML' };

const INK = { light: '#000', dark: '#f7f7f7' };
const SQUARE = 6, COLUMNS = 141, ROWS = 8;      // 846 px in all, the width of a README on a profile
const DOT = 3, SPACE = 40;                      // px per dot of the letters, px between two names
const MOST = 4, LEAST = 5;                      // languages named, percent a language needs; the others are drawn together

const QUERY = `query ($login: String!) {
  user(login: $login) { repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) { nodes {
    name
    languages(first: 20, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
  } } }
}`;

export function count(repositories) {
  if (!Array.isArray(repositories)) throw new Error('There is no list of repositories');
  const sizes = {};
  for (const { name, languages } of repositories) {
    if (SKIP.includes(name)) continue;
    for (const { size, node } of languages.edges) {
      if (!Number.isSafeInteger(size) || size < 0) throw new Error('A language has a wrong size');
      const language = TOGETHER[node.name] ?? node.name;
      sizes[language] = (sizes[language] ?? 0) + size;
    }
  }
  const total = Object.values(sizes).reduce((sum, size) => sum + size, 0);
  if (!total) throw new Error('There are no languages');
  const languages = Object.entries(sizes)
    .map(([name, size]) => ({ name, percent: size / total * 100 }))
    .filter(({ name, percent }) => percent >= LEAST && canWrite(name))
    .sort((a, b) => b.percent - a.percent)
    .slice(0, MOST);
  // The smallest join the others until the names fit in one line.
  while (true) {
    const rest = 100 - languages.reduce((sum, { percent }) => sum + percent, 0);
    const all = rest < 1 ? languages : [...languages, { name: 'Other', percent: rest }];
    if (languages.length < 2 || label(all).right <= COLUMNS * SQUARE) return all;
    languages.pop();
  }
}

// The languages from much to little: solid, then fewer and fewer squares.
const PATTERNS = [
  () => true,
  (x, y) => x % 2 || y % 2,
  (x, y) => (x + y) % 2 === 0,
  (x, y) => x % 2 === 0 && y % 2 === 0,
  (x, y) => y % 2 === 0 && (x + y) % 4 === 0,
];

function fill(pattern, columns, rows, square, left, top) {
  let path = '';
  for (let y = 0; y < rows; y++) for (let x = 0, from = 0; x <= columns; x++) {
    if (x < columns && pattern(x, y)) continue;
    if (x > from) path += `M${left + from * square} ${top + y * square}h${(x - from) * square}v${square}h-${(x - from) * square}z`;
    from = x + 1;
  }
  return path;
}

// The names side by side, each behind a small piece of its pattern.
function label(languages, top = 0) {
  let path = '', left = 0, right = 0;
  languages.forEach(({ name }, i) => {
    const text = write(name, left + 10 * DOT, top, DOT);
    path += fill(PATTERNS[i], 7, 7, DOT, left, top) + text.path;
    right = text.right;
    left = right + SPACE;
  });
  return { path, right };
}

export function draw(languages, theme) {
  const width = COLUMNS * SQUARE, names = ROWS * SQUARE + 24, height = names + 9 * DOT;
  let path = label(languages, names).path, sum = 0;
  languages.forEach(({ percent }, i) => {
    const from = Math.round(sum / 100 * COLUMNS), to = Math.round((sum += percent) / 100 * COLUMNS);
    const gap = i < languages.length - 1 ? 1 : 0;
    path += fill(PATTERNS[i], Math.max(1, to - from - gap), ROWS, SQUARE, from * SQUARE, 0);
  });
  const words = languages.map(({ name, percent }) => `${name} ${Math.round(percent)}%`).join(', ');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title">
<title id="title">Languages in my public repositories: ${words}</title>
<path fill="${INK[theme]}" shape-rendering="crispEdges" d="${path}"/>
</svg>
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const languages = count((await ask(QUERY))?.repositories?.nodes);
  await save(process.argv[2] ?? '.', 'languages', theme => draw(languages, theme));
}
