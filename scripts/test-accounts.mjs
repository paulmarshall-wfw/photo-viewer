import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'photo-viewer-accounts-'));
const library = path.join(root, 'library');
fs.mkdirSync(library);
process.env.SETUP_LIBRARY_PATH = library;
process.env.PHOTO_VIEWER_SECURE_SESSION_COOKIE = 'true';
process.env.DATA_DIR = root;

const { getSqlite, closeDb } = await import('../server/dist/db/connection.js');
const { runMigrations } = await import('../server/dist/db/migrate.js');
const { buildApp } = await import('../server/dist/app.js');
const { getActiveAdministrators, updateUser } = await import('../server/dist/auth/service.js');

let app;
const password = () => randomBytes(24).toString('base64url');
const legacyPassword = password();
const replacementPassword = password();
const adminPassword = password();
const guestPassword = password();
const changedPassword = password();
const legacyToken = 'L'.repeat(32);
const jpeg = await import('sharp').then(({ default: sharp }) =>
  sharp({ create: { width: 32, height: 24, channels: 3, background: '#2a463c' } }).jpeg().toBuffer());
fs.mkdirSync(path.join(library, 'family'));
fs.writeFileSync(path.join(library, 'family/photo.jpg'), jpeg);

async function start() {
  app = await buildApp();
  app.log.level = 'silent';
}

function request(method, url, { payload, cookie, headers = {} } = {}) {
  return app.inject({ method, url, payload, headers: { ...(cookie && { cookie }), ...headers } });
}

function session(response, expectedCode = 200) {
  assert.equal(response.statusCode, expectedCode, response.body);
  const cookie = String(response.headers['set-cookie']);
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=Strict/i);
  assert.match(cookie, /Secure/i);
  assert.equal('passwordHash' in response.json().user, false);
  return cookie.split(';')[0];
}

function login(email, value) {
  return request('POST', '/api/auth/login', { payload: { email, password: value } });
}

try {
  const db = getSqlite();
  // Rehearse a database with exactly the migrations installed in the prior release.
  db.exec('CREATE TABLE _migrations (name TEXT PRIMARY KEY, applied_at TEXT)');
  for (const file of fs.readdirSync(new URL('../server/src/db/migrations/', import.meta.url)).sort()) {
    if (file.startsWith('0006_')) break;
    db.exec(fs.readFileSync(new URL(`../server/src/db/migrations/${file}`, import.meta.url), 'utf8'));
    db.prepare('INSERT INTO _migrations VALUES (?, datetime())').run(file);
  }
  const insert = db.prepare('INSERT INTO users (id,email,display_name,role,session_token,invite_token,revoked_at,created_at) VALUES (?,?,?,?,?,?,?,?)');
  const timestamp = new Date().toISOString();
  insert.run('legacy-admin','Legacy@Example.invalid','Owner','admin',legacyToken,null,null,timestamp);
  insert.run('legacy-user','family@example.invalid',null,'user',null,'old-invitation',null,timestamp);
  insert.run('legacy-revoked','revoked@example.invalid','Former user','user',null,null,timestamp,timestamp);
  db.prepare('INSERT INTO config VALUES (?,?)').run('setup_complete','true');
  db.prepare('INSERT INTO config VALUES (?,?)').run('photos_path',library);
  db.prepare('INSERT INTO folders (id,path,name,indexed_at) VALUES (?,?,?,?)').run('family','family','Family',timestamp);
  const folder = db.prepare('INSERT INTO folders (id,path,name,parent_path,indexed_at) VALUES (?,?,?,?,?)');
  folder.run('nested','Nested [folder]','Nested folder',null,timestamp);
  folder.run('child','Nested [folder]/child','Child','Nested [folder]',timestamp);
  folder.run('empty','Nested','Empty parent',null,timestamp);
  fs.mkdirSync(path.join(library, 'Nested [folder]/child'), { recursive: true });
  fs.writeFileSync(path.join(library, 'Nested [folder]/child/nested.jpg'), jpeg);
  db.prepare('INSERT INTO photos (id,folder_path,filename,file_path,file_size,file_modified_at,format,indexed_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('photo','family','photo.jpg','family/photo.jpg',jpeg.length,timestamp,'jpeg',timestamp);
  db.prepare('INSERT INTO photos (id,folder_path,filename,file_path,file_size,file_modified_at,format,indexed_at) VALUES (?,?,?,?,?,?,?,?)')
    .run('nested-photo','Nested [folder]/child','nested.jpg','Nested [folder]/child/nested.jpg',jpeg.length,timestamp,'jpeg',timestamp);
  db.prepare('INSERT INTO comments (id,photo_id,user_id,body,created_at) VALUES (?,?,?,?,?)').run('comment','photo','legacy-user','Original comment',timestamp);
  db.prepare('INSERT INTO albums VALUES (?,?,?,?,?,?)').run('album','Family','private','legacy-user',timestamp,timestamp);
  const preservedTables = ['folders','photos','comments','albums'];
  const snapshot = () => preservedTables.map(table => db.prepare(`SELECT * FROM ${table}`).all());
  const before = snapshot();

  runMigrations();
  runMigrations();
  assert.deepEqual(snapshot(), before);
  assert.equal(db.prepare('SELECT count(*) AS total FROM users WHERE session_token IS NOT NULL OR invite_token IS NOT NULL').get().total, 0);
  await start();
  const legacyCookie = `pv_session=${legacyToken}`;
  assert.equal((await request('GET', '/api/auth/me', { cookie: legacyCookie })).statusCode, 401);
  assert.equal((await request('POST', '/api/auth/accept-invite', { payload: { token: 'old-invitation' } })).statusCode, 401);
  assert.equal((await login('legacy@example.invalid', legacyPassword)).statusCode, 401);
  const [owner] = getActiveAdministrators();
  assert.equal(owner.id, 'legacy-admin');
  await updateUser(owner.id, { email: 'admin@example.invalid', password: adminPassword });
  const admin = session(await login('ADMIN@example.invalid', adminPassword));

  const guest = { displayName: 'Family guest', email: 'family@example.invalid', password: guestPassword };
  assert.equal((await request('POST', '/api/admin/users', { cookie: admin, payload: guest })).statusCode, 409);
  assert.equal((await request('PATCH', '/api/admin/users/legacy-user', { cookie: admin, payload: guest })).statusCode, 200);
  const legacy = session(await login(guest.email, guestPassword));
  assert.equal((await request('GET', '/api/albums/album', { cookie: legacy })).statusCode, 200);
  assert.equal((await request('GET', '/api/photos/photo', { cookie: legacy })).statusCode, 200);
  const rootFolders = (await request('GET', '/api/folders/', { cookie: legacy })).json().subfolders;
  const nestedParent = rootFolders.find(folder => folder.id === 'nested');
  assert.equal(nestedParent.photoCount, 0);
  assert.equal(nestedParent.hasNestedPhotos, true);
  assert.equal(rootFolders.find(folder => folder.id === 'empty').hasNestedPhotos, false);
  const nested = await request('GET', '/api/folders/Nested%20%5Bfolder%5D/child', { cookie: legacy });
  assert.equal(nested.json().photos[0].id, 'nested-photo');
  assert.equal((await request('GET', '/api/admin/users', { cookie: legacy })).statusCode, 403);
  assert.equal((await request('POST', '/api/admin/users', { cookie: legacy, payload: guest })).statusCode, 403);
  assert.equal((await request('PATCH', '/api/admin/users/legacy-user', { cookie: legacy, payload: guest })).statusCode, 403);
  assert.equal((await request('DELETE', '/api/admin/users/legacy-admin', { cookie: legacy })).statusCode, 403);
  assert.equal((await request('GET', '/api/photos/photo')).statusCode, 401);

  const newGuest = { ...guest, email: 'new@example.invalid' };
  assert.equal((await request('POST', '/api/admin/users', {
    cookie: admin, payload: newGuest, headers: { origin: 'https://another.invalid', host: 'photo.example.invalid' },
  })).statusCode, 403);
  const added = await request('POST', '/api/admin/users', {
    cookie: admin, payload: { ...newGuest, role: 'admin' }, headers: { origin: 'https://photo.example.invalid', host: 'photo.example.invalid' },
  });
  assert.equal(added.statusCode, 201, added.body);
  assert.equal(added.json().user.role, 'user');
  const userId = added.json().user.id;
  const guestSession = session(await login(newGuest.email, guestPassword));
  const changedEmail = 'updated@example.invalid';
  assert.equal((await request('PATCH', `/api/admin/users/${userId}`, { cookie: admin, payload: { email: changedEmail, password: changedPassword } })).statusCode, 200);
  assert.equal((await request('GET', '/api/photos/photo', { cookie: guestSession })).statusCode, 401);
  assert.equal((await login(newGuest.email, guestPassword)).statusCode, 401);
  assert.equal((await login(changedEmail, guestPassword)).statusCode, 401);
  const updatedSession = session(await login(changedEmail, changedPassword));

  await app.close();
  await start();
  assert.equal((await request('GET', '/api/photos/photo', { cookie: updatedSession })).statusCode, 200);
  assert.equal((await request('DELETE', `/api/admin/users/${userId}`, { cookie: admin })).statusCode, 200);
  assert.equal((await request('GET', '/api/photos/photo', { cookie: updatedSession })).statusCode, 401);
  assert.equal((await login(changedEmail, changedPassword)).statusCode, 401);
  assert.equal((await request('PATCH', '/api/admin/users/legacy-revoked', { cookie: admin, payload: { password: guestPassword } })).statusCode, 200);
  assert.equal((await login('revoked@example.invalid', guestPassword)).statusCode, 401);

  const users = (await request('GET', '/api/admin/users', { cookie: admin })).json().users;
  for (const user of users) assert.deepEqual(Object.keys(user).sort(), ['createdAt','displayName','email','hasPassword','id','revokedAt','role']);
  assert.equal(new Set(db.prepare('SELECT password_hash FROM users WHERE password_hash IS NOT NULL').all().map(row => row.password_hash)).size, 4);
  assert.equal((await request('DELETE', '/api/admin/users/legacy-admin', { cookie: admin })).statusCode, 400);
  const ownerEdit = await request('PATCH', '/api/admin/users/legacy-admin', {
    cookie: admin, payload: { email: 'owner@example.invalid', password: replacementPassword },
  });
  assert.equal(ownerEdit.statusCode, 200, ownerEdit.body);
  assert.equal(ownerEdit.json().signInRequired, true);
  assert.equal((await request('GET', '/api/auth/me', { cookie: admin })).statusCode, 401);
  const replacement = session(await login('owner@example.invalid', replacementPassword));
  db.prepare('UPDATE users SET session_expires_at = ? WHERE id = ?').run('2000-01-01T00:00:00.000Z', 'legacy-admin');
  assert.equal((await request('GET', '/api/auth/me', { cookie: replacement })).statusCode, 401);
  for (let i = 0; i < 8; i++) {
    const response = await login('rate-check@example.invalid', legacyPassword);
    assert.equal(response.statusCode, 401);
    assert.equal(response.json().error, 'Email address or password is incorrect.');
  }
  assert.equal((await login('rate-check@example.invalid', legacyPassword)).statusCode, 429);
  assert.deepEqual(snapshot(), before);
  console.log('PASS: legacy auth migration, account administration, sessions, permissions, throttling and preserved library data.');
} finally {
  await app?.close();
  closeDb();
  fs.rmSync(root, { recursive: true, force: true });
}
