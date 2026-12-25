import { readFileSync } from 'node:fs';
import { createApp } from './app.js';
import { createFeed } from './instagram/feed.js';

const readData = (name) => JSON.parse(readFileSync(new URL(`../data/${name}`, import.meta.url), 'utf8'));

const feed = createFeed({ backup: readData('backup-photos.json'), order: readData('photo-order.json') });
const server = createApp({ feed }).listen(process.env.PORT || 3000, (error) => {
  if (error) throw error;
  console.info(`[server] listening on port ${server.address().port}`);
  feed.start();
});
server.keepAliveTimeout = 95_000; // longer than Heroku's router keeps an idle connection

process.once('SIGTERM', () => {
  feed.stop();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 10_000).unref();
});
