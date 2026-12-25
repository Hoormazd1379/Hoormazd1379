// Turns Instagram posts into the photos the gallery wants: one per post, with the address to fetch and the words for the page.

const PROFILE = 'https://www.instagram.com/hoormazd.lens/';
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function readPosts(posts) {
  return posts.flatMap((post) => {
    const picture = pictureOf(post);
    if (!picture) return [];
    return [{ key: String(picture.id), postId: String(post.id), url: picture.url, href: safeLink(post.permalink), alt: describe(picture.alt || post.alt_text || firstLine(post.caption), post.timestamp) }];
  });
}

// A photo is itself, a video its still cover, an album its first picture.
function pictureOf(item) {
  if (item.media_type === 'IMAGE') return { id: item.id, url: item.media_url ?? null, alt: item.alt_text };
  if (item.media_type === 'VIDEO') return { id: item.id, url: item.thumbnail_url ?? null, alt: item.alt_text };
  if (item.media_type !== 'CAROUSEL_ALBUM') return null;
  if (!item.children) return { id: item.id, url: item.media_url ?? null, alt: item.alt_text };
  const children = Array.isArray(item.children.data) ? item.children.data : [];
  return children.filter((child) => /^\d+$/.test(String(child?.id)) && child.media_type !== 'CAROUSEL_ALBUM').map(pictureOf).find(Boolean) ?? null;
}

const firstLine = (caption) => String(caption ?? '').replace(/[#@][\p{L}\p{N}_.]+/gu, '').trim().split('\n')[0];

const CAMERA_DATA = /\d ?mm\b|f\/\d|\bISO ?\d|\bfilm\b|portra|kodak|helios|zenit|^photo( from)?$|^shot on|^[A-Z][a-z]+ \d{4}$/i;

// Many captions are camera data. What is left of the words, or else "Photo", and the day it was taken or posted.
export function describe(words, timestamp) {
  const text = String(words ?? '').replace(/[\p{Cc}\s]+/gu, ' ').trim().slice(0, 200);
  const dayFirst = text.match(/(\d{1,2}) ([A-Z][a-z]+) (\d{4})/);
  const monthFirst = dayFirst ? null : text.match(/([A-Z][a-z]+) (\d{1,2}) (\d{4})/);
  const [found, day, month, year] = dayFirst ?? (monthFirst ? [monthFirst[0], monthFirst[2], monthFirst[1], monthFirst[3]] : []);
  const posted = new Date(String(timestamp ?? '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2')); // Meta writes +0000
  let date = '';
  if (MONTHS.includes(month)) date = `${Number(day)} ${month} ${year}`;
  else if (!Number.isNaN(posted.getTime())) date = `${posted.getUTCDate()} ${MONTHS[posted.getUTCMonth()]} ${posted.getUTCFullYear()}`;
  const rest = (MONTHS.includes(month) ? text.replace(found, '') : text).split(/,\s*/).map((part) => part.trim())
    .filter((part) => /[\p{L}\p{N}]/u.test(part) && !CAMERA_DATA.test(part)).join(', ');
  return [rest || 'Photo', date].filter(Boolean).join(', ');
}

function safeLink(value) {
  const url = URL.parse(String(value ?? ''));
  return url?.protocol === 'https:' && ['www.instagram.com', 'instagram.com'].includes(url.hostname) ? url.href : PROFILE;
}
