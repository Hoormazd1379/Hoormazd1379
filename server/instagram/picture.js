import sharp from 'sharp';
import { FeedError } from './errors.js';
import { get } from './http.js';

const WALL = { height: 720 }; // sharp on good screens in the rows of the gallery
const LARGE = { width: 2048, height: 2048, fit: 'inside' }; // for one photo that fills the screen. Instagram's own files are about this size.
const MAX_BYTES = 8 * 1024 * 1024;
const HOSTS = ['cdninstagram.com', 'fbcdn.net'];

// One picture at a time on one thread, and nothing kept: this decides how much memory the server needs.
sharp.concurrency(1);
sharp.cache(false);

export async function fetchPicture(address, { isAllowed = isInstagramAddress, signal } = {}) {
  if (!isAllowed(address)) throw new FeedError('picture-host', (URL.parse(String(address))?.hostname ?? '').replace(/[^\w.-]/g, '').slice(0, 100));
  const { status, body } = await get(address, { maxBytes: MAX_BYTES, signal });
  if (status !== 200) throw new FeedError('picture-http', String(status), { status });
  return makeCopies(body);
}

// Only https, only Instagram's picture servers, no port and no user name.
export function isInstagramAddress(address) {
  const url = URL.parse(String(address));
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password) return false;
  return HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`));
}

// Two WebP copies, never cropped or enlarged, turned the right way. sharp leaves camera and location data out.
export async function makeCopies(original) {
  try {
    const image = sharp(original, { limitInputPixels: 50_000_000 });
    const { format } = await image.metadata();
    if (!['jpeg', 'png', 'webp'].includes(format)) throw new Error('format');
    const copy = async (size) => {
      const { data, info } = await image.clone().autoOrient().resize({ ...size, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer({ resolveWithObject: true });
      return { bytes: data, width: info.width, height: info.height };
    };
    return { wall: await copy(WALL), large: await copy(LARGE) };
  } catch {
    throw new FeedError('not-a-picture');
  }
}
