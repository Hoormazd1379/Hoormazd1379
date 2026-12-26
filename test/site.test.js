import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createApp } from '../server/app.js';

const photo = (number) => ({ src: `/gallery-photos/${number}.webp`, width: 576, height: 720, alt: `"Quoted" </script> ${number}`, href: 'https://www.instagram.com/p/a/', large: { src: `/gallery-photos/${number}-large.webp`, width: 1638, height: 2048 } });
let photos = Array.from({ length: 40 }, (_, i) => photo(i + 1));
const feed = { getPhotos: () => photos, getFile: (name) => (name === '1.webp' ? { bytes: Buffer.from('picture') } : undefined), isHealthy: () => true };

let server;
const get = (path, options) => fetch(`http://127.0.0.1:${server.address().port}${path}`, { redirect: 'manual', ...options });
before(async () => {
  server = createApp({ feed }).listen(0, '127.0.0.1');
  await new Promise((resolve) => { server.once('listening', resolve); });
});
after(() => {
  server.closeAllConnections();
  server.close();
});

test('every address answers', async () => {
  for (const path of ['/', '/work', '/cv.pdf', '/thesis.pdf', '/share.png', '/robots.txt', '/sitemap.xml', '/favicon.ico', '/gallery-photos/1.webp']) {
    assert.equal((await get(path)).status, 200, path);
  }
  for (const path of ['/nothing', '/gallery-photos/2.webp', '/..%2fpackage.json', '/server/index.js']) assert.equal((await get(path)).status, 404, path);
});

test('old addresses move for good', async () => {
  for (const [from, to] of [['/index.html', '/'], ['/qr', '/'], ['/work.html', '/work'], ['/cv', '/work'], ['/CV', '/work']]) {
    const response = await get(from);
    assert.deepEqual([response.status, response.headers.get('location')], [301, to]);
  }
});

test('security headers, and a policy that fits the pages', async () => {
  for (const path of ['/', '/work', '/nothing']) {
    const response = await get(path);
    const policy = response.headers.get('content-security-policy');
    const html = await response.text();
    assert.equal(response.headers.get('x-powered-by'), null);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(!policy.includes('unsafe'));
    for (const [, script] of html.matchAll(/<script>(.*?)<\/script>/gs)) assert.ok(policy.includes(createHash('sha256').update(script).digest('base64')));
    assert.ok(!/ style="| on\w+="|<style/.test(html), 'inline style or handler');
    assert.ok(!/(src|srcset)="https?:|rel="(stylesheet|preload|icon)" href="https?:/.test(html), 'a file from another address');
  }
});

test('files with a version are kept for a year, everything else is not', async () => {
  const html = await (await get('/')).text();
  const linked = [...html.matchAll(/(?:href|src|srcset)="(\/[^"]+\?v=\w+)"/g)].map((match) => match[1]);
  assert.ok(linked.length > 10);
  for (const path of linked) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.match(response.headers.get('cache-control'), /immutable/, path);
  }
  for (const path of ['/', '/share.png', '/css/base.css', '/css/base.css?v=old']) assert.doesNotMatch((await get(path)).headers.get('cache-control'), /immutable/);
});

test('text is compressed', async () => {
  assert.equal((await get('/work', { headers: { 'accept-encoding': 'br' } })).headers.get('content-encoding'), 'br');
});

test('the first 14 photos are in the page, the rest waits as a list', async () => {
  const read = async () => {
    const html = await (await get('/work')).text();
    return [html.match(/<li><a href="https:\/\/www\.instagram/g).length, JSON.parse(html.match(/id="more-photos">(.*?)<\/script>/s)[1]), html];
  };
  const [count, more, html] = await read();
  assert.deepEqual([count, more.length], [14, 26]);
  assert.deepEqual(more[0], photo(15));
  assert.ok(html.includes('data-large="/gallery-photos/1-large.webp" data-width="1638" data-height="2048"'));
  assert.ok(html.includes('alt="&quot;Quoted&quot; &lt;/script&gt; 1"'));
  photos = photos.slice(0, 18);
  const [all, none] = await read();
  assert.deepEqual([all, none.length], [18, 0]);
  photos = [{ ...photo(1), large: undefined }]; // like the backup photos
  const [one, , page] = await read();
  assert.equal(one, 1);
  assert.ok(!page.includes('data-large'));
});
