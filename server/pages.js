import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const FIRST_PHOTOS = 14; // in the page itself. "Show more" brings the rest.

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ESCAPES[character]);

// The backup photos have no large copy.
const largeCopy = ({ large }) => (large ? ` data-large="${escape(large.src)}" data-width="${large.width}" data-height="${large.height}"` : '');

const photoItem = (photo) => `      <li><a href="${escape(photo.href)}"${largeCopy(photo)}><span class="shot"><img src="${escape(photo.src)}" width="${photo.width}" height="${photo.height}" loading="lazy" decoding="async" alt="${escape(photo.alt)}"></span></a></li>`;

export function createPages(directory, addVersions) {
  const read = (name) => readFileSync(join(directory, name), 'utf8');
  const home = addVersions(read('home.html'));
  const notFound = addVersions(read('404.html'));
  const work = read('work.html');

  let photosInPage;
  let workPage;
  function renderWork(photos) {
    if (photos === photosInPage) return workPage;
    const rest = photos.length - FIRST_PHOTOS;
    const count = rest < FIRST_PHOTOS / 3 ? photos.length : FIRST_PHOTOS; // a few last ones come along: alone they would make one huge row
    const more = JSON.stringify(photos.slice(count)).replaceAll('<', '\\u003c');
    const items = photos.slice(0, count).map(photoItem).join('\n');
    workPage = addVersions(work.replace(/{{(photos|morePhotos)}}/g, (_, name) => (name === 'photos' ? items : more)));
    photosInPage = photos;
    return workPage;
  }

  // The security policy allows exactly the inline scripts that are in the pages.
  const inlineScripts = new Set([home, notFound, work].flatMap((html) => [...html.matchAll(/<script>(.*?)<\/script>/gs)].map((match) => match[1])));
  const scriptHashes = [...inlineScripts].map((script) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`);

  return { home, notFound, renderWork, scriptHashes };
}
