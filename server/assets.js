// Serves public/. Pages, styles and scripts link to files with a version made from their content (/css/base.css?v=1a2b3c4d5e),
// so browsers may keep those for a year. Any other address is kept for an hour.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import express from 'express';

const YEAR = 'public, max-age=31536000, immutable';
const HOUR = 'public, max-age=3600';

export function createAssets(directory) {
  const names = new Set(readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(directory.length).replaceAll('\\', '/')));
  const files = new Map();

  // Styles and scripts are rewritten too, so a new font or module gives them a new version as well.
  function read(name) {
    if (!files.has(name)) {
      const isText = ['.css', '.js'].includes(extname(name));
      const content = readFileSync(join(directory, name));
      const body = isText ? addVersions(content.toString('utf8'), name) : null;
      files.set(name, { body, version: createHash('sha256').update(body ?? content).digest('hex').slice(0, 10) });
    }
    return files.get(name);
  }

  function addVersions(text, from = '') {
    const absolute = text.replace(/(?<=from '|import ')\.\//g, `${from.slice(0, from.lastIndexOf('/'))}/`);
    return absolute.replace(/(?<=["'( ])\/[\w./-]+\.\w+/g, (name) => (names.has(name) && !name.endsWith('.pdf') ? `${name}?v=${read(name).version}` : name));
  }

  const router = express.Router();
  const setCaching = (res, name) => res.set('Cache-Control', res.req.query.v === read(name).version ? YEAR : HOUR);
  router.get(/\.(css|js)$/, (req, res, next) => {
    if (!names.has(req.path)) return next();
    setCaching(res, req.path);
    return res.type(extname(req.path)).send(read(req.path).body);
  });
  router.use(express.static(directory, {
    index: false,
    redirect: false,
    cacheControl: false,
    setHeaders: (res, path) => setCaching(res, path.slice(directory.length).replaceAll('\\', '/')),
  }));
  return { router, addVersions };
}
