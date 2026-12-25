import { join } from 'node:path';
import compression from 'compression';
import express from 'express';
import { createAssets } from './assets.js';
import { PHOTO_PATH } from './instagram/feed.js';
import { createPages } from './pages.js';

const ROOT = join(import.meta.dirname, '..');
const MOVED = { '/index.html': '/', '/qr': '/', '/work.html': '/work', '/cv': '/work' };

export function createApp({ feed, log = console }) {
  const assets = createAssets(join(ROOT, 'public'));
  const pages = createPages(join(ROOT, 'views'), assets.addVersions);
  const app = express();
  app.disable('x-powered-by');

  const policy = [
    "default-src 'none'", `script-src 'self' ${pages.scriptHashes.join(' ')}`, "style-src 'self'", "img-src 'self'", "font-src 'self'",
    "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  ].join('; ');
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': policy,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Permissions-Policy': 'camera=(), geolocation=(), microphone=(), payment=(), usb=()',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Strict-Transport-Security': 'max-age=31536000', // browsers ignore it without https
      'X-Content-Type-Options': 'nosniff',
    });
    next();
  });
  app.use(compression());

  const sendPage = (res, html) => res.set('Cache-Control', 'public, max-age=300').type('html').send(html);
  app.get('/', (req, res) => sendPage(res, pages.home));
  app.get('/work', (req, res) => sendPage(res, pages.renderWork(feed.getPhotos())));
  app.get(Object.keys(MOVED), (req, res) => res.set('Cache-Control', 'public, max-age=3600').redirect(301, MOVED[req.path.replace(/\/$/, '').toLowerCase()]));

  // For an uptime monitor: 503 when the photos have not been updated for two days.
  app.get(`${PHOTO_PATH}/health`, (req, res) => {
    const ok = feed.isHealthy();
    res.status(ok ? 200 : 503).set('Cache-Control', 'no-store').json({ ok });
  });
  app.get(`${PHOTO_PATH}/:file`, (req, res, next) => {
    const picture = feed.getFile(req.params.file);
    if (!picture) return next();
    // One day: long enough for Cloudflare to do the work, short enough that a deleted photo does not live on for long.
    return res.set('Cache-Control', 'public, max-age=86400').type('webp').send(picture.bytes);
  });

  app.use(assets.router);

  app.use((req, res) => res.status(404).set('Cache-Control', 'no-store').type('html').send(pages.notFound));
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    const status = error.status >= 400 && error.status < 500 ? error.status : 500;
    if (status === 500) log.error('[server]', error);
    return res.status(status).set('Cache-Control', 'no-store').type('text').send(status === 500 ? 'Something went wrong.' : 'Bad request.');
  });
  return app;
}
