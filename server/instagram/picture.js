import sharp from 'sharp';
import { FeedError } from './errors.js';
import { get } from './http.js';

const HEIGHT = 720; // sharp on good screens in the rows of the gallery
const MAX_BYTES = 8 * 1024 * 1024;
const HOSTS = ['cdninstagram.com', 'fbcdn.net'];

// One picture at a time on one thread, and nothing kept: this decides how much memory the server needs.
sharp.concurrency(1);
sharp.cache(false);

export async function fetchPicture(address, { isAllowed = isInstagramAddress, signal } = {}) {
  if (!isAllowed(address)) throw new FeedError('picture-host', (URL.parse(String(address))?.hostname ?? '').replace(/[^\w.-]/g, '').slice(0, 100));
  const { status, body } = await get(address, { maxBytes: MAX_BYTES, signal });
  if (status !== 200) throw new FeedError('picture-http', String(status), { status });
  return shrink(body);
}

// Only https, only Instagram's picture servers, no port and no user name.
export function isInstagramAddress(address) {
  const url = URL.parse(String(address));
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

// A small WebP, never cropped, turned the right way. sharp leaves camera and location data out.
export async function shrink(original) {
  try {
    const image = sharp(original, { limitInputPixels: 50_000_000 });
    const { format } = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error('format');
    const { data, info } = await image.autoOrient().resize({ height: HEIGHT, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
    return { bytes: data, width: info.width, height: info.height };
  } catch {
    throw new FeedError('not-a-picture');
  }
}
