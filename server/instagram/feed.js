// Keeps two copies of each of the account's photos in memory, one for the wall and a large one, and checks for new and deleted posts every three hours.
// Until the first check is done, and whenever something goes wrong, the photos already on show stay.
import { createHash } from 'node:crypto';
import { createApi } from './api.js';
import { FeedError, HELP, NEEDS_OWNER } from './errors.js';
import { arrange } from './order.js';
import { fetchPicture, isInstagramAddress } from './picture.js';
import { readPosts } from './posts.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const REFRESH = 3 * HOUR;
const RETRY_MINUTES = [1, 5, 15, 60];
const SYNC_LIMIT = 10 * MINUTE;
const MAX_POSTS = 200;
const PICTURES_AT_ONCE = 2;
const MAX_FRESH_ADDRESSES = 20; // per check

export const PHOTO_PATH = '/gallery-photos';

const withName = (key, copy) => ({ ...copy, file: `${key}-${createHash('sha256').update(copy.bytes).digest('hex').slice(0, 12)}.webp` });
const describeFile = ({ file, width, height }) => ({ src: `${PHOTO_PATH}/${file}`, width, height });

// `apiBase` and `isAllowed` exist for the tests. No setting reaches them, so nothing can send the token to another server.
export function createFeed({ backup, order = [], env = process.env, log = console, now = Date.now, apiBase, isAllowed = isInstagramAddress }) {
  let secret = null; // set once the token is known, so that say() can hide it
  const token = readSetting('INSTAGRAM_ACCESS_TOKEN', /^[\w.|~+/=-]{8,2000}$/); // an odd character would make fetch throw an error that quotes the token
  secret = token;
  const pageId = readSetting('INSTAGRAM_PAGE_ID', /^\d{3,30}$/);
  const api = token ? createApi({ token, pageId, base: apiBase }) : null;
  const startedAt = now();

  let photos = backup;
  let isLive = false;
  let pictures = new Map(); // key -> its two copies
  let files = new Map(); // file name -> one copy
  let lastSuccess = null;
  let isDoubtful = false;
  let failures = 0;
  let running = null;
  let timer = null;
  let stopper = null;

  function readSetting(name, form) {
    const value = String(env[name] ?? '').trim();
    if (!value) return null;
    if (form.test(value)) return value;
    say('warn', `${name} does not have the expected form and is ignored`);
    return null;
  }

  function say(level, message) {
    log[level](`[instagram] ${secret ? String(message).replaceAll(secret, '[hidden]') : message}`);
  }

  async function load(item, signal, budget) {
    try {
      return await fetchPicture(item.url, { isAllowed, signal });
    } catch (error) {
      const isExpired = error.code === 'picture-http' && [400, 401, 403, 404, 410].includes(error.status);
      if (!isExpired || budget.freshAddresses <= 0) throw error;
      budget.freshAddresses--;
      const [fresh] = readPosts([await api.getPost(item.postId, signal)]);
      if (fresh?.key !== item.key || !fresh.url) throw error;
      return fetchPicture(fresh.url, { isAllowed, signal });
    }
  }

  async function sync(signal) {
    const wanted = readPosts(arrange(await api.listPosts(MAX_POSTS, signal), order));
    if (!wanted.length) throw new FeedError('empty-list');

    // The list is complete, so whatever is not in it is gone. A sudden big loss is believed only when the next check says the same.
    const keys = new Set(wanted.map((item) => item.key));
    const goneCount = [...pictures.keys()].filter((key) => !keys.has(key)).length;
    if (goneCount >= 5 && goneCount > pictures.size / 2 && !isDoubtful) {
      isDoubtful = true;
      throw new FeedError('many-gone', `${goneCount} of ${pictures.size}`, { waitMinutes: 10 });
    }
    isDoubtful = false;

    const next = new Map([...pictures].filter(([key]) => keys.has(key)));
    const missing = wanted.filter((item) => !next.has(item.key));
    const newCount = missing.length;
    const problems = new Map();
    const budget = { freshAddresses: MAX_FRESH_ADDRESSES };
    const work = async () => {
      for (let item = missing.shift(); item; item = missing.shift()) {
        try {
          if (!item.url) throw new FeedError('no-address');
          const { wall, large } = await load(item, signal, budget);
          next.set(item.key, { wall: withName(item.key, wall), large: withName(item.key, large) });
        } catch (error) {
          if (!(error instanceof FeedError)) throw error;
          problems.set(error.message, (problems.get(error.message) ?? 0) + 1);
        }
      }
    };
    await Promise.all(Array.from({ length: PICTURES_AT_ONCE }, work));
    if (signal.aborted) throw new FeedError('stopped');

    for (const [reason, count] of problems) say('warn', `${count} photo(s) not loaded: ${reason}`);
    const failed = [...problems.values()].reduce((sum, count) => sum + count, 0);
    if (!next.size || (!isLive && failed > next.size)) throw new FeedError('few-photos', `${next.size} loaded, ${failed} failed`);

    pictures = next;
    files = new Map([...next.values()].flatMap(({ wall, large }) => [[wall.file, wall], [large.file, large]]));
    photos = wanted.filter((item) => next.has(item.key)).map(({ key, alt, href }) => {
      const { wall, large } = next.get(key);
      return { ...describeFile(wall), alt, href, large: describeFile(large) };
    });
    isLive = true;
    lastSuccess = now();
    say('info', `showing ${photos.length} photos (${newCount - failed} new, ${goneCount} removed)`);
    return failed;
  }

  // Never throws and never runs twice at once. Returns the pause before the next check.
  function check() {
    running ??= runCheck().finally(() => { running = null; });
    return running;
  }

  async function runCheck() {
    stopper = new AbortController();
    const retry = () => (failures < RETRY_MINUTES.length ? RETRY_MINUTES[failures++] * MINUTE : REFRESH);
    try {
      const failed = await sync(AbortSignal.any([stopper.signal, AbortSignal.timeout(SYNC_LIMIT)]));
      if (failed) return retry();
      failures = 0;
      return REFRESH;
    } catch (error) {
      if (stopper.signal.aborted) return REFRESH;
      if (!(error instanceof FeedError)) {
        // A mistake in this code: say where, not what, because the text could quote data.
        const place = String(error?.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line)).slice(0, 3).join('');
        say('error', `unexpected ${error?.name ?? 'error'}${place}`);
        return retry();
      }
      const needsOwner = NEEDS_OWNER.has(error.code);
      say(needsOwner ? 'error' : 'warn', `${error.message}. ${HELP[error.code] ?? 'The server tries again by itself.'} Still showing ${photos.length} ${isLive ? 'photos' : 'backup photos'}.`);
      if (error.code === 'rate-limit') return Math.min(Math.max(error.waitMinutes, 60), 24 * 60) * MINUTE;
      if (error.waitMinutes) return error.waitMinutes * MINUTE;
      return needsOwner ? REFRESH : retry();
    }
  }

  async function loop() {
    const pause = await check();
    if (timer === null) return;
    timer = setTimeout(loop, pause);
    timer.unref();
  }

  return {
    getPhotos: () => photos,
    getFile: (name) => files.get(name),
    check,
    start() {
      if (!api) return say('warn', `no-token. ${HELP['no-token']} Showing the backup photos.`);
      timer = 0;
      loop();
    },
    stop() {
      clearTimeout(timer);
      timer = null;
      stopper?.abort();
    },
    // Healthy: just started, or a check has worked within two days.
    isHealthy: () => (lastSuccess === null ? Boolean(api) && now() - startedAt < 30 * MINUTE : now() - lastSuccess < 48 * HOUR),
  };
}
