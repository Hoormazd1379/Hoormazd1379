// A stand-in for Meta's API and picture servers on this computer. `posts` is newest first, `broken` makes everything fail.
import http from 'node:http';
import sharp from 'sharp';

const ACCOUNT = '17840000000000001';
const PAGE_SIZE = 5;

export async function startFakeInstagram(token) {
  const picture = await sharp({ create: { width: 1080, height: 1350, channels: 3, background: '#777' } }).jpeg().toBuffer();
  const fake = { posts: [], broken: false, token, listCalls: 0, tokenLeaks: 0, picture };

  const server = http.createServer((request, response) => {
    const url = new URL(request.url, fake.base);
    const send = (status, body) => {
      response.writeHead(status, { 'content-type': 'application/json' });
      response.end(JSON.stringify(body));
    };
    if (url.search.includes(token)) fake.tokenLeaks++;
    if (fake.broken) return request.destroy();
    if (url.pathname.startsWith('/pictures/')) {
      if (request.headers.authorization) fake.tokenLeaks++;
      response.writeHead(200, { 'content-type': 'image/jpeg' });
      return response.end(typeof fake.picture === 'function' ? fake.picture(url.pathname.slice(10)) : fake.picture);
    }
    // Meta really does quote the token in some messages.
    if (request.headers.authorization !== `Bearer ${fake.token}`) return send(400, { error: { code: 190, message: `Bad token ${request.headers.authorization}` } });
    if (url.pathname.endsWith('/me/assigned_instagram_accounts')) return send(200, { data: [{ id: ACCOUNT }] });
    if (!url.pathname.endsWith(`/${ACCOUNT}/media`)) return send(400, { error: { code: 100, error_subcode: 33 } });
    fake.listCalls++;
    const start = Number(url.searchParams.get('after') ?? 0);
    const end = start + PAGE_SIZE;
    const data = fake.posts.slice(start, end).map((post) => ({ ...post, media_url: `${fake.base}/pictures/${post.id}` }));
    return send(200, { data, paging: end < fake.posts.length ? { next: `${fake.base}/next?access_token=hidden&after=${end}` } : {} });
  });

  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  fake.base = `http://127.0.0.1:${server.address().port}`;
  fake.close = () => {
    server.closeAllConnections();
    return new Promise((resolve) => { server.close(resolve); });
  };
  return fake;
}

export const createPost = (number, extra = {}) => ({
  id: String(1000 + number),
  media_type: 'IMAGE',
  permalink: `https://www.instagram.com/p/post${number}/`,
  timestamp: '2026-05-03T10:00:00+0000',
  alt_text: `Harbour ${number}`,
  ...extra,
});
