import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import sharp from 'sharp';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-viewer-thumbnails-'));
const library = path.join(root, 'library');
const data = path.join(root, 'data');
const gate = path.join(root, 'hold');
const loader = path.join(root, 'hold-worker.mjs');
const password = randomBytes(24).toString('hex');
let child;
let base;
let admin;
let guest;
let output = '';

async function until(test, timeout = 30_000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = await test();
    if (value) return value;
    await sleep(100);
  }
  throw new Error('Expected fixture condition was not reached.');
}

async function start() {
  output = '';
  child = spawn(process.execPath, ['server/dist/index.js'], {
    env: {
      ...process.env, DATA_DIR: data, SETUP_LIBRARY_PATH: library, LIBRARY_EXPECTED_ID: 'test-library',
      CLIENT_DIST_DIR: path.resolve('client/dist'), HOST: '127.0.0.1', PORT: '0',
      SESSION_SECRET: randomBytes(32).toString('hex'), PHOTO_VIEWER_SECURE_SESSION_COOKIE: 'false',
      NODE_OPTIONS: `--import=${loader}`,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', chunk => { output += chunk; });
  child.stderr.on('data', chunk => { output += chunk; });
  base = await until(() => /Server listening at (http:\/\/127\.0\.0\.1:\d+)/.exec(output)?.[1]);
}

async function stop() {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  await new Promise(resolve => {
    child.once('exit', resolve);
    child.kill('SIGTERM');
  });
}

function get(url, cookie = admin) {
  return fetch(`${base}${url}`, { headers: cookie ? { cookie } : {} });
}

function post(url, body, cookie = admin) {
  return fetch(`${base}${url}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: JSON.stringify(body),
  });
}

async function session(response) {
  assert.equal(response.status, 200, await response.text());
  return response.headers.get('set-cookie').split(';')[0];
}

async function status(folder) {
  const query = folder === undefined ? '' : `?folder=${encodeURIComponent(folder)}`;
  return (await (await get(`/api/thumbnail-jobs${query}`)).json()).job;
}

async function photoId(folder, name) {
  const photos = (await (await get(`/api/folders/${folder}`)).json()).photos;
  return photos.find(photo => photo.filename === name).id;
}

try {
  fs.mkdirSync(path.join(library, 'Family'), { recursive: true });
  fs.mkdirSync(path.join(library, 'Other'));
  fs.mkdirSync(path.join(library, 'Family', 'Child'));
  fs.writeFileSync(path.join(library, '.photo-viewer-library-id'), 'test-library');
  const image = sharp({ create: { width: 40, height: 30, channels: 3, background: '#c69559' } });
  const jpeg = await image.clone().jpeg().toBuffer();
  const tiff = await image.clone().tiff().toBuffer();
  for (let index = 0; index < 101; index++) fs.writeFileSync(path.join(library, 'Family', `photo-${index}.jpg`), jpeg);
  fs.writeFileSync(path.join(library, 'Family', 'Child', 'child.jpg'), jpeg);
  fs.writeFileSync(path.join(library, 'Other', 'held.tif'), tiff);
  fs.writeFileSync(path.join(library, 'Other', 'cached.jpg'), jpeg);
  fs.writeFileSync(path.join(library, 'Other', 'invalid.jpg'), 'invalid JPEG');
  fs.writeFileSync(gate, '');
  // Hold only the TIFF worker inside a source read. Count real worker starts for deduplication.
  fs.writeFileSync(loader, `
    import fs from 'node:fs';
    import fsp from 'node:fs/promises';
    import { setTimeout as sleep } from 'node:timers/promises';
    if (process.argv[1]?.endsWith('/server/dist/index.js')) {
      const schedule = globalThis.setTimeout;
      globalThis.setTimeout = (fn, delay, ...args) => schedule(fn, delay === 120000 ? 1500 : delay, ...args);
    }
    if (process.argv[1]?.endsWith('/image-worker.js') && process.argv[2] === 'render') {
      const work = JSON.parse(process.argv[3]);
      fs.appendFileSync(${JSON.stringify(path.join(root, 'workers'))}, work.filePath + '\\n');
      if (work.filePath.endsWith('/held.tif')) {
        const stat = fsp.stat;
        fsp.stat = async (...args) => {
          if (String(args[0]).endsWith('/held.tif')) {
            while (fs.existsSync(${JSON.stringify(gate)})) await sleep(20);
          }
          return stat(...args);
        };
      }
    }
  `);
  await start();
  admin = await session(await post('/api/setup', { displayName: 'Owner', email: 'owner@example.invalid', password, photosPath: library }));
  assert.equal((await post('/api/index', { includeSubfolders: true })).status, 200);
  await until(async () => (await (await get('/api/index/progress')).json()).phase === 'complete');
  const created = await post('/api/admin/users', { displayName: 'Guest', email: 'guest@example.invalid', password });
  assert.equal(created.status, 201, await created.text());
  guest = await session(await post('/api/auth/login', { email: 'guest@example.invalid', password }, ''));

  const tile = id => `/api/photos/${id}/thumbnail`;
  const cachedId = await photoId('Other', 'cached.jpg');
  const heldId = await photoId('Other', 'held.tif');
  const jpegId = await photoId('Family', 'photo-0.jpg');
  const workerLog = () => fs.readFileSync(path.join(root, 'workers'), 'utf8').trim().split('\n');
  assert.equal((await get(tile(cachedId))).status, 200);
  const held = get(tile(heldId));
  await until(() => workerLog().includes('Other/held.tif'));
  assert.equal((await get(tile(cachedId))).status, 200);
  const duplicate = await Promise.all([get(tile(jpegId)), get(tile(jpegId))]);
  assert.deepEqual(duplicate.map(response => response.status), [200, 200]);
  assert.equal(workerLog().filter(file => file === 'Family/photo-0.jpg').length, 1);
  assert.equal((await held).status, 503);
  fs.unlinkSync(gate);
  // The response deadline can precede the child process's close event.
  await until(async () => {
    const response = await get(tile(heldId));
    if (response.status === 503) {
      await response.arrayBuffer();
      return false;
    }
    assert.equal(response.status, 200);
    await response.arrayBuffer();
    return true;
  });

  assert.equal((await post('/api/thumbnail-jobs', { action: 'start', folder: 'Family' }, '')).status, 401);
  assert.equal((await post('/api/thumbnail-jobs', { action: 'start' }, guest)).status, 403);
  assert.equal((await post('/api/thumbnail-jobs', { action: 'start', folder: 'Missing' }, guest)).status, 404);
  assert.equal((await post('/api/thumbnail-jobs', { action: 'start', folder: 'Family' }, guest)).status, 200);
  assert.equal((await post('/api/thumbnail-jobs', { action: 'start', folder: 'Family' })).status, 200);
  const done = await until(async () => {
    const job = await status('Family');
    return job?.state === 'complete' && job;
  });
  assert.deepEqual([done.total, done.generated, done.cached, done.failed], [101, 100, 1, 0]);
  assert.equal(workerLog().some(file => file.includes('/Child/')), false);

  fs.renameSync(library, `${library}.offline`);
  assert.equal((await post('/api/thumbnail-jobs', { action: 'start' })).status, 200);
  await until(async () => (await status())?.state === 'waiting');
  await stop();
  await start();
  admin = await session(await post('/api/auth/login', { email: 'owner@example.invalid', password }, ''));
  assert.equal((await status()).state, 'waiting');
  assert.equal((await post('/api/thumbnail-jobs', { action: 'pause' })).status, 200);
  await stop();
  await start();
  admin = await session(await post('/api/auth/login', { email: 'owner@example.invalid', password }, ''));
  assert.equal((await status()).state, 'paused');
  assert.equal((await post('/api/thumbnail-jobs', { action: 'resume' })).status, 200);
  await until(async () => (await status())?.state === 'waiting');
  fs.renameSync(`${library}.offline`, library);
  const libraryDone = await until(async () => {
    const job = await status();
    return job?.state === 'complete' && job;
  });
  assert.deepEqual([libraryDone.checked, libraryDone.generated, libraryDone.cached, libraryDone.failed], [105, 1, 103, 1]);
  assert.equal(workerLog().filter(file => file === 'Other/invalid.jpg').length, 2);
  assert.equal((await post('/api/thumbnail-jobs', { action: 'retry' })).status, 200);
  await until(async () => (await status())?.state === 'complete');
  assert.equal(workerLog().filter(file => file === 'Other/invalid.jpg').length, 3);
  assert.deepEqual(fs.readFileSync(path.join(library, 'Family', 'photo-0.jpg')), jpeg);
  assert.equal(fs.readdirSync(path.join(data, 'cache', 'thumbnails')).some(name => name.startsWith('.pending-')), false);
  console.log('PASS: live HTTP thumbnail isolation, worker timeout, duplicate requests, folder pagination, roles, restart, NAS recovery, retry and cache publication.');
} catch (error) {
  console.error(output.slice(-1500));
  throw error;
} finally {
  fs.rmSync(gate, { force: true });
  await stop();
  fs.rmSync(root, { recursive: true, force: true });
}
