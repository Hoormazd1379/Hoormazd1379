import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import sharp from 'sharp';
import { createFeed } from '../server/instagram/feed.js';
import { isInstagramAddress, makeCopies } from '../server/instagram/picture.js';
import { describe } from '../server/instagram/posts.js';
import { createPost, startFakeInstagram } from './fake-instagram.js';

const TOKEN = 'FAKEtokenForTests1234567890';
const HOUR = 3_600_000;
const backup = [{ src: '/images/photos/01.webp', width: 576, height: 720, alt: 'Photo', href: 'https://www.instagram.com/p/a/' }];

let fake;
let lines;
let time;
const open = (options = {}) => createFeed({
  backup, env: { INSTAGRAM_ACCESS_TOKEN: TOKEN }, apiBase: fake.base, isAllowed: () => true, now: () => time,
  log: Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (line) => lines.push(line)])), ...options,
});
const altsOf = (feed) => feed.getPhotos().map((photo) => photo.alt.split(',')[0]);

beforeEach(async () => {
  fake = await startFakeInstagram(TOKEN);
  fake.posts = Array.from({ length: 12 }, (_, i) => createPost(12 - i));
  lines = [];
  time = Date.now();
});
afterEach(async () => {
  await fake.close();
  assert.equal(fake.tokenLeaks, 0);
  assert.ok(!lines.join().includes(TOKEN), 'the token is in the log');
});

test('shows the backup photos without a token', () => {
  const feed = open({ env: {} });
  feed.start();
  assert.deepEqual(feed.getPhotos(), backup);
  assert.equal(feed.isHealthy(), false);
});

test('loads every post, new ones first, then the given order', async () => {
  const feed = open({ order: ['post3', 'post9'] });
  assert.deepEqual(feed.getPhotos(), backup);
  await feed.check();
  assert.deepEqual(altsOf(feed).slice(0, 2), ['Harbour 12', 'Harbour 11']);
  assert.deepEqual(altsOf(feed).slice(-2), ['Harbour 3', 'Harbour 9']);
  const [photo] = feed.getPhotos();
  assert.deepEqual([photo.width, photo.height], [576, 720]);
  assert.deepEqual([photo.large.width, photo.large.height], [1080, 1350]);
  for (const { src } of [photo, photo.large]) assert.ok(feed.getFile(src.split('/').pop()).bytes.length > 0);
});

test('adds a new post and removes a deleted one', async () => {
  const feed = open();
  await feed.check();
  const [{ src, large }] = feed.getPhotos();
  fake.posts = [createPost(13), ...fake.posts.slice(1)];
  await feed.check();
  assert.equal(altsOf(feed)[0], 'Harbour 13');
  assert.ok(!altsOf(feed).includes('Harbour 12'));
  for (const gone of [src, large.src]) assert.equal(feed.getFile(gone.split('/').pop()), undefined);
});

test('believes a sudden big loss only the second time', async () => {
  const feed = open();
  await feed.check();
  fake.posts = fake.posts.slice(0, 2);
  await feed.check();
  assert.equal(feed.getPhotos().length, 12);
  await feed.check();
  assert.equal(feed.getPhotos().length, 2);
});

test('keeps the photos when the token dies or Instagram is down', async () => {
  const feed = open();
  await feed.check();
  fake.token = 'another';
  await feed.check();
  fake.broken = true;
  await feed.check();
  assert.equal(feed.getPhotos().length, 12);
  assert.ok(lines.some((line) => line.includes('token-invalid')));
  time += 47 * HOUR;
  assert.equal(feed.isHealthy(), true);
  time += 2 * HOUR;
  assert.equal(feed.isHealthy(), false);
});

test('copies are turned the right way, never cropped or enlarged, and hold no camera data', async () => {
  const image = sharp({ create: { width: 3000, height: 2000, channels: 3, background: '#777' } });
  const turned = await image.withExif({ IFD0: { Make: 'Camera', Orientation: '6' } }).jpeg().toBuffer();
  const { wall, large } = await makeCopies(await sharp(turned).withMetadata({ orientation: 6 }).toBuffer());
  for (const [copy, width, height] of [[wall, 480, 720], [large, 1365, 2048]]) {
    const info = await sharp(copy.bytes).metadata();
    assert.deepEqual([info.format, info.width, info.height, info.exif], ['webp', width, height, undefined]);
  }
  const small = await makeCopies(await sharp({ create: { width: 300, height: 200, channels: 3, background: '#777' } }).png().toBuffer());
  for (const copy of [small.wall, small.large]) assert.deepEqual([copy.width, copy.height], [300, 200]);
  await assert.rejects(makeCopies(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>')), /not-a-picture/);
});

test('only loads pictures from Instagram', () => {
  assert.ok(isInstagramAddress('https://scontent.cdninstagram.com/a.jpg'));
  for (const address of ['http://scontent.cdninstagram.com/a.jpg', 'https://cdninstagram.com.example.org/a.jpg', 'https://localhost/a.jpg', 'https://fbcdn.net:8443/a']) assert.ok(!isInstagramAddress(address), address);
});

test('describes a photo without its camera data', () => {
  assert.equal(describe('26 December 2024, 120mm f/4.5 1/200s ISO800', '2025-01-10T10:00:15+0000'), 'Photo, 26 December 2024');
  assert.equal(describe('March 13 2024, 50mm f/2.8 1/400s ISO160'), 'Photo, 13 March 2024');
  assert.equal(describe('Shot on Kodak GB 200-7 film', '2025-02-03T09:00:07+0000'), 'Photo, 3 February 2025');
  assert.equal(describe('1 March 2025, HC Lugano 4:2 EHC Biel-Bienne'), 'HC Lugano 4:2 EHC Biel-Bienne, 1 March 2025');
  assert.equal(describe('', undefined), 'Photo');
});

test('a token pasted with quotes is ignored, and the backup photos stay', () => {
  const feed = open({ env: { INSTAGRAM_ACCESS_TOKEN: `"${TOKEN}"` } });
  assert.deepEqual(feed.getPhotos(), backup);
  assert.match(lines.join(), /does not have the expected form/);
  assert.ok(!lines.join().includes(TOKEN));
});

test('only real dates are taken out of a caption', () => {
  assert.equal(describe('Top 10 Moments 2025', '2025-02-03T10:00:00+0000'), 'Top 10 Moments 2025, 3 February 2025');
  assert.equal(describe('Zurich, 12 March 2024', '2025-02-03T10:00:00+0000'), 'Zurich, 12 March 2024');
});
